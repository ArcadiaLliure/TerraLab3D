/**
 * Renderitzador de la capa de llums nocturns del terreny basat en Three.js.
 * Utilitza GPU Instanced Billboards amb textura radial càlida orgànica.
 *
 * ⚠️ SUSPÈS (2026-09-22): La representació ordinària de llums terrestres
 * procedimentals ha estat desactivada per decisió funcional. La distribució
 * procedimental no disposa de base geogràfica real (vectorització de ciutats,
 * carreteres o altres elements). El codi es conserva íntegre per a una futura
 * reactivació quan es disposi de dades geogràfiques apropiades.
 *
 * El camp emissiu VIIRS (7.1-B) i el solver de skyglow atmosfèric (7.1-C)
 * continuen operatius independentment d'aquesta capa.
 *
 * Requisits clau originals:
 * - A cota de terra (vista caminant / peu a terra), les bombetes s'esvaeixen per no
 *   bloquejar la vista ni generar taques amples sobre el terreny local.
 * - En vista aèria / vol (avió, sobrevol > 15m), emergeixen com a milers de punts lluminosos
 *   orgànics i càlids (estil vol nocturn sobre Barcelona).
 * - Billboard GPU: cada instància s'orienta automàticament cap a la càmera en l'espai de vista.
 */

import * as THREE from "three";
import type { GroundLightPointDto, GroundLightsSnapshot } from "../../../contracts/ground_lights_contracts";
import type { TerrainWorldAnchor } from "../../../types/terrain";
import { projectCoordinateToTerrainWorld } from "../../../application/TerrainCoordinateProjector";

const MAX_INSTANCES = 25_000;

function createRadialLightTexture(): THREE.Texture {
  if (typeof document === "undefined") {
    return new THREE.Texture();
  }
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 64, 64);
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    // Gradient orgànic: nucli central compacte i corona càlida suau
    gradient.addColorStop(0.0, "rgba(255, 255, 245, 1.0)");
    gradient.addColorStop(0.08, "rgba(255, 235, 185, 0.90)");
    gradient.addColorStop(0.22, "rgba(255, 185, 95, 0.45)");
    gradient.addColorStop(0.45, "rgba(225, 120, 30, 0.12)");
    gradient.addColorStop(0.75, "rgba(160, 60, 10, 0.015)");
    gradient.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

export class GroundLightsLayerRenderer {
  readonly root = new THREE.Group();
  private readonly lightTexture: THREE.Texture;
  private readonly pointMaterial: THREE.MeshBasicMaterial;
  private readonly pointGeometry: THREE.PlaneGeometry;

  private instancedMesh: THREE.InstancedMesh | null = null;
  private residualMesh: THREE.InstancedMesh | null = null;

  private currentAnchor: TerrainWorldAnchor = { latitudeDeg: 41.387, longitudeDeg: 2.170 };
  private observerElevationM = 0.0;
  private currentSnapshot: GroundLightsSnapshot | null = null;
  private isEnabled = true;
  private isDiagnosticOnly = false;
  private disposed = false;

  private _instanceCount = 0;
  private _residualCount = 0;
  private _totalProxy = 0;

  constructor(parent: THREE.Object3D) {
    this.root.name = "groundLightsRoot";
    this.lightTexture = createRadialLightTexture();

    // Material emissiu amb GPU Billboarding
    this.pointMaterial = new THREE.MeshBasicMaterial({
      map: this.lightTexture,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      opacity: 1.0,
    });
    this.pointMaterial.customProgramCacheKey = () => "GroundLightsBillboardShader_v3";

    // Hook shader per convertir quads en billboards orientats a càmera amb mida aparent garantida
    this.pointMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = `
        varying float vDistFade;
        ${shader.vertexShader}
      `;
      shader.vertexShader = shader.vertexShader.replace(
        "#include <project_vertex>",
        `
        #ifdef USE_INSTANCING
          // Transformar la posició de la instància al view space (com si fos un punt)
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          
          float dist = length(mvPosition.xyz);
          
          // Recuperem l'escala de la matriu d'instància
          float instanceScale = length(instanceMatrix[0].xyz);
          
          // Garanteix que els llums distants mantenen una mida sub-píxel visible i orgànica (glow perceptiu)
          float quadSize = max(instanceScale, dist * 0.0050); // Ajustat per més visibilitat distant
          mvPosition.xy += position.xy * quadSize;
          gl_Position = projectionMatrix * mvPosition;
          
          // Proximity fade: s'esvaeix suau a prop per evitar interseccions
          vDistFade = smoothstep(12.0, 35.0, dist);
        #else
          vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          vDistFade = 1.0;
        #endif
        `
      );

      shader.fragmentShader = `
        varying float vDistFade;
        ${shader.fragmentShader}
      `;
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <dithering_fragment>",
        `
        #include <dithering_fragment>
        gl_FragColor.rgb *= vDistFade;
        gl_FragColor.a *= vDistFade;
        `
      );
    };

    // Geometria d'1x1 en el pla XY centrat a l'origen
    this.pointGeometry = new THREE.PlaneGeometry(1, 1);

    parent.add(this.root);
  }

  get instanceCount(): number {
    return this._instanceCount;
  }

  get residualCount(): number {
    return this._residualCount;
  }

  get totalProxy(): number {
    return this._totalProxy;
  }

  public setAnchor(anchor: TerrainWorldAnchor, observerElevationM: number = 0.0): void {
    this.currentAnchor = anchor;
    this.observerElevationM = Number.isFinite(observerElevationM) ? observerElevationM : 0.0;
    if (this.currentSnapshot) {
      this.rebuildMeshes(this.currentSnapshot);
    }
  }

  public updateCamera(camera: THREE.Camera): void {
    this.root.visible = this.isEnabled;
    this.pointMaterial.opacity = 1.0;
  }

  public setVisible(visible: boolean): void {
    this.isEnabled = visible;
    this.root.visible = this.isEnabled;
  }

  public setDiagnosticOnly(diagnosticOnly: boolean): void {
    this.isDiagnosticOnly = diagnosticOnly;
  }

  public updateSnapshot(snapshot: GroundLightsSnapshot): void {
    if (this.disposed) return;
    this.currentSnapshot = snapshot;
    this.isEnabled = snapshot.enabled;
    this.isDiagnosticOnly = snapshot.diagnosticOnly;
    this.root.visible = this.isEnabled;
    this.rebuildMeshes(snapshot);
  }

  private rebuildMeshes(snapshot: GroundLightsSnapshot): void {
    // Netejar instàncies prèvies
    if (this.instancedMesh) {
      this.root.remove(this.instancedMesh);
      this.instancedMesh.dispose();
      this.instancedMesh = null;
    }
    if (this.residualMesh) {
      this.root.remove(this.residualMesh);
      this.residualMesh.dispose();
      this.residualMesh = null;
    }

    const allPoints: GroundLightPointDto[] = [];
    const residualEntries: Array<{
      centerLat: number;
      centerLon: number;
      elevation: number | null;
      weight: number;
      sizeM: number;
    }> = [];
    this._totalProxy = snapshot.totalProxy;

    for (const cell of snapshot.cells) {
      for (const p of cell.points) {
        allPoints.push(p);
      }
      if (cell.residualWeight > 0.01) {
        const [w, s, e, n] = cell.footprint;
        const midLat = (s + n) / 2;
        const midLon = (w + e) / 2;
        residualEntries.push({
          centerLat: midLat,
          centerLon: midLon,
          elevation: cell.elevation,
          weight: cell.residualWeight,
          sizeM: Math.min(500.0 * (cell.factor || 1), 500.0),
        });
      }
    }

    this._instanceCount = allPoints.length;
    this._residualCount = residualEntries.length;

    const R = 6_371_000.0;
    const obsElevation = this.observerElevationM;

    // InstancedMesh per a punts de llum orgànics (billboards)
    if (allPoints.length > 0) {
      const count = Math.min(allPoints.length, MAX_INSTANCES);
      const mesh = new THREE.InstancedMesh(this.pointGeometry, this.pointMaterial, count);
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

      const dummy = new THREE.Object3D();
      const color = new THREE.Color();
      const baseColor = new THREE.Color(0xffe29a);

      let validIndex = 0;
      for (let i = 0; i < count; i++) {
        const p = allPoints[i];
        if (!p) continue;
        const worldPos = projectCoordinateToTerrainWorld(this.currentAnchor, {
          latitudeDeg: p.lat,
          longitudeDeg: p.lon,
        });
        if (!worldPos) continue;

        // Ancoratge ENU amb curvatura terrestre coincident amb el terreny DEM:
        const distance = Math.hypot(worldPos.eastM, worldPos.northM);
        const theta = Math.min(distance / R, Math.PI * 0.5);
        const ptElevation = p.elevation !== null && Number.isFinite(p.elevation) ? p.elevation : 0.0;
        const terrainRadius = R + ptElevation;
        // Posicionat 2.0m per sobre de la superfície per emular fanals i il·luminació viària
        const curvedUp = terrainRadius * Math.cos(theta) - (R + obsElevation) + 2.0;

        dummy.position.set(worldPos.eastM, curvedUp, -worldPos.northM);

        // Mida orgànica de punt de llum visible des de l'aire (3.5m a 8.5m)
        const scale = Math.max(3.5, Math.min(p.size * 0.18, 9.0));
        dummy.scale.set(scale, scale, scale);
        dummy.updateMatrix();

        mesh.setMatrixAt(validIndex, dummy.matrix);

        // Escalat de brillantor perceptiva segons pes:
        if (p.weight > 100.0) {
          const logW = Math.log10(p.weight);
          // logW va de ~4.8 (fanal rural feble) a ~8.2 (nucli metropolità intens)
          const norm = Math.max(0.0, Math.min(1.0, (logW - 4.8) / 3.4));
          // Llums petites rurals suaus (0.4..0.7), grans nuclis brillants (0.9..1.9)
          const intensity = 0.45 + norm * 1.45;
          // Temperatura de color: fanals rurals més ambre/sodi càlid, nuclis blanc càlid
          color.setRGB(
            1.0,
            0.72 + 0.22 * norm,
            0.38 + 0.40 * norm
          ).multiplyScalar(intensity);
        } else {
          const intensity = Math.min(Math.max(p.weight * 0.35, 0.4), 1.8);
          color.copy(baseColor).multiplyScalar(intensity);
        }
        mesh.setColorAt(validIndex, color);

        validIndex++;
      }

      mesh.count = validIndex;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
      this.instancedMesh = mesh;
      this.root.add(mesh);
    }

    if (residualEntries.length > 0) {
      const count = Math.min(residualEntries.length, MAX_INSTANCES);
      const mesh = new THREE.InstancedMesh(this.pointGeometry, this.pointMaterial, count);
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

      const dummy = new THREE.Object3D();
      const color = new THREE.Color();
      const baseColor = new THREE.Color(0xffe29a);

      let validIndex = 0;
      for (let i = 0; i < count; i++) {
        const p = residualEntries[i];
        if (!p) continue;
        const worldPos = projectCoordinateToTerrainWorld(this.currentAnchor, {
          latitudeDeg: p.centerLat,
          longitudeDeg: p.centerLon,
        });
        if (!worldPos) continue;

        const distance = Math.hypot(worldPos.eastM, worldPos.northM);
        const theta = Math.min(distance / R, Math.PI * 0.5);
        const ptElevation = p.elevation !== null && Number.isFinite(p.elevation) ? p.elevation : 0.0;
        const terrainRadius = R + ptElevation;
        const curvedUp = terrainRadius * Math.cos(theta) - (R + obsElevation) + 0.8;

        dummy.position.set(worldPos.eastM, curvedUp, -worldPos.northM);
        dummy.scale.set(p.sizeM, p.sizeM, p.sizeM);
        dummy.updateMatrix();

        mesh.setMatrixAt(validIndex, dummy.matrix);

        const logW = Math.max(1.0, Math.log10(Math.max(1.0, p.weight)));
        const intensity = Math.min(0.2 + logW * 0.15, 0.8);
        color.copy(baseColor).multiplyScalar(intensity);
        mesh.setColorAt(validIndex, color);

        validIndex++;
      }

      mesh.count = validIndex;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
      this.residualMesh = mesh;
      this.root.add(mesh);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.instancedMesh) {
      this.root.remove(this.instancedMesh);
      this.instancedMesh.dispose();
      this.instancedMesh = null;
    }
    if (this.residualMesh) {
      this.root.remove(this.residualMesh);
      this.residualMesh.dispose();
      this.residualMesh = null;
    }
    this.pointMaterial.dispose();
    this.pointGeometry.dispose();
    this.lightTexture.dispose();
    this.root.clear();
  }
}
