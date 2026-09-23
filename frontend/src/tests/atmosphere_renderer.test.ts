import { describe, it, expect, beforeEach } from "vitest";
import * as THREE from "three";
import { AtmosphereRenderer } from "../view/three/AtmosphereRenderer";
import type { SkyEnvironmentSnapshot } from "../../contracts/sky_environment_contracts";

describe("AtmosphereRenderer - Commutador i Modes de Diagnòstic (Pas 7.1-C)", () => {
  let parent: THREE.Object3D;
  let renderer: AtmosphereRenderer;

  beforeEach(() => {
    parent = new THREE.Object3D();
    renderer = new AtmosphereRenderer(parent);
  });

  const createDummySnapshot = (enabled: boolean): SkyEnvironmentSnapshot => ({
    generation: 1,
    solarSystemGeneration: 1,
    sunAltitudeDeg: -45,
    sunAzimuthDeg: 0,
    sunDirectionENU: [0, 1, 0],
    twilightPhase: "night",
    twilightFactor: 1.0,
    turbidity: 2.5,
    solarDiscTransmission: 0.0,
    skyEclipseDimmingFactor: 1.0,
    observerLat: 41.0,
    observerLon: 2.0,
    observerElevation: 0.0,
    atmosphereEnabled: true,
    lightPollutionEnabled: enabled,
    lightPollutionMode: "automatic",
    bortleClass: 5.0,
    artificialSkyBrightness: 1.0,
    naturalSkyBrightness: 0.1,
    zenithMagnitudeLimit: 6.0,
    visibility: {
      starLimitMag: 6.0,
      dsoLimitSurfaceBrightness: 22.0,
      dsoContrastThreshold: 0.1,
      skyGlowRadiance: 0.1
    },
    zenithColorLinear: [0, 0, 0],
    horizonColorLinear: [0, 0, 0],
    groundColorLinear: [0, 0, 0]
  });

  it("garanteix que el commutador global ordinari apaga el senyal sencer cap al shader", () => {
    // Escenari: L'usuari fa clic a "Desactivada" a la pestanya Cel.
    const snapshotOff = createDummySnapshot(false);
    renderer.updateEnvironment(snapshotOff);
    
    // Obtenim els uniforms passant pel material del mesh
    const mesh = parent.children[0] as THREE.Mesh;
    const material = mesh.material as THREE.ShaderMaterial;
    
    // El uniform "u_lightPollutionEnabled" ha d'haver canviat a false,
    // que el shader utilitzarà per tallar TOTALMENT qualsevol sumatori d'artificial,
    // ja sigui textura (direccional) o analític (fallback).
    expect(material.uniforms.u_lightPollutionEnabled.value).toBe(false);
    
    // A més a més, el fallback analític s'anul·la a TS
    expect(material.uniforms.u_artificialBrightness.value).toBe(0.0);
  });

  it("garanteix que el commutador global ordinari l'encén i restaura els fallbacks si no hi ha textura", () => {
    // Escenari: L'usuari fa clic a "Activada" a la pestanya Cel.
    const snapshotOn = createDummySnapshot(true);
    renderer.updateEnvironment(snapshotOn);
    
    const mesh = parent.children[0] as THREE.Mesh;
    const material = mesh.material as THREE.ShaderMaterial;
    
    expect(material.uniforms.u_lightPollutionEnabled.value).toBe(true);
    // El fallback (u_artificialBrightness) és superior a 0 perquè bortle=5.0
    expect(material.uniforms.u_artificialBrightness.value).toBeGreaterThan(0.0);
  });

  it("respecta que els modes diagnòstics tenen la seva pròpia via d'activació al shader", () => {
    const mesh = parent.children[0] as THREE.Mesh;
    const material = mesh.material as THREE.ShaderMaterial;

    // Per defecte estem en ordinari (0)
    expect(material.uniforms.u_diagnosticMode.value).toBe(0);

    // Seleccionem natural
    renderer.setDiagnosticMode(1);
    expect(material.uniforms.u_diagnosticMode.value).toBe(1);

    // Seleccionem artificial
    renderer.setDiagnosticMode(2);
    expect(material.uniforms.u_diagnosticMode.value).toBe(2);

    // El diagnostic mode es modifica de manera totalment independent al snapshot ordinari
    renderer.updateEnvironment(createDummySnapshot(false));
    expect(material.uniforms.u_diagnosticMode.value).toBe(2);
  });
});
