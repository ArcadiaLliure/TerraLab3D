import * as THREE from "three";
import type { LightingEnvironmentSnapshot } from "../contracts/lighting_environment_contracts";
import { DemTerrainLayerRenderer } from "../view/three/layers/DemTerrainLayerRenderer";
import { SceneLightingController } from "../view/three/lighting/SceneLightingController";
import { applyRendererColorPolicy } from "../view/three/rendererColorPolicy";

type Mode = "no-moon" | "receives-only" | "casts-and-receives";
type Grid = { readonly axisM: readonly number[]; readonly elevationsM: readonly number[] };

function heightGrid(): Grid {
  const axisM = Array.from({ length: 65 }, (_, i) => (i - 32) * 5);
  const elevationsM = axisM.flatMap((z) => axisM.map((x) =>
    37 * Math.max(0, 1 - Math.abs(x) / 17) * Math.max(0, 1 - (Math.abs(z) / 100) ** 4)));
  return { axisM, elevationsM };
}

function terrainResource(grid: Grid) {
  const axis = grid.axisM;
  const size = axis.length;
  const heights = grid.elevationsM;
  const position = new Float32Array(size * size * 3);
  const normals = new Float32Array(size * size * 3);
  const faces: number[] = [];
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const index = row * size + column;
      const front = Math.max(0, row - 1);
      const back = Math.min(row + 1, size - 1);
      const left = Math.max(0, column - 1);
      const right = Math.min(column + 1, size - 1);
      const dx = (heights[row * size + right]! - heights[row * size + left]!) / (axis[right]! - axis[left]!);
      const dy = (heights[back * size + column]! - heights[front * size + column]!) / (axis[back]! - axis[front]!);
      position.set([axis[column]!, heights[index]!, -axis[row]!], index * 3);
      normals.set(new THREE.Vector3(-dx, 1, dy).normalize().toArray(), index * 3);
      if (row + 1 < size && column + 1 < size) {
        faces.push(index, index + 1, index + size, index + 1, index + size + 1, index + size);
      }
    }
  }
  const surfaceIndexCount = faces.length;
  // A redundant face at the end stands in for the render-only skirt indices.
  const indices = Uint32Array.from([...faces, 0, 1, size]);
  const buffer = new ArrayBuffer(position.byteLength + normals.byteLength + indices.byteLength);
  new Float32Array(buffer, 0, position.length).set(position);
  new Float32Array(buffer, position.byteLength, normals.length).set(normals);
  new Uint32Array(buffer, position.byteLength + normals.byteLength, indices.length).set(indices);
  const metadata = {
    observerGeneration: 1, version: 1, tileKey: "fixture-local", spanM: axis.at(-1)! - axis[0]!,
    minEastM: axis[0]!, minNorthM: axis[0]!, gridSize: size,
    vertexCount: size * size, indexCount: indices.length, surfaceIndexCount,
    bufferLayout: {
      position: { offset: 0, length: position.byteLength },
      normal: { offset: position.byteLength, length: normals.byteLength },
      index: { offset: position.byteLength + normals.byteLength, length: indices.byteLength },
    },
  };
  return { metadata, buffer };
}

function create(grid?: Grid, moonAzimuth = 90, moonAltitude = 30) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  applyRendererColorPolicy(renderer);
  const width = 620, height = 480;
  renderer.setSize(width, height);
  document.body.style.margin = "0";
  document.body.append(renderer.domElement);
  const world = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-120, 120, 120 * height / width, -120 * height / width, 1, 2000);
  camera.position.set(0, 450, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const terrain = new DemTerrainLayerRenderer(world);
  const shadows = new SceneLightingController(world, renderer);
  const az = THREE.MathUtils.degToRad(moonAzimuth), alt = THREE.MathUtils.degToRad(moonAltitude);
  const lighting: LightingEnvironmentSnapshot = {
    generation: 1, timestampUtc: "2026-12-24T00:00:00Z",
    sourceSkyGeneration: 1, sourceSolarSystemGeneration: 1,
    directSolarVisibilityFactor: 1, lunarDirectVisibilityFactor: 1,
    sun: {
      enabled: false, directionToSourceENU: [0, -1, 0], altitudeDeg: -20,
      colorLinear: [1, 1, 1], intensity: 0, intensityKind: "visual", quality: "scientific",
    },
    moon: {
      enabled: true, directionToSourceENU: [Math.sin(az) * Math.cos(alt), Math.sin(alt), Math.cos(az) * Math.cos(alt)],
      altitudeDeg: moonAltitude, colorLinear: [0.67, 0.68, 0.84],
      // Mateixa escala relativa del compositor, no una conversió a lux.
      intensity: 0.15 * 10 ** (-0.4 * 0.25 / Math.sin(alt)), intensityKind: "relative", quality: "scientific",
    },
    skyDiffuse: {
      enabled: false, zenithColorLinear: [0, 0, 0], horizonColorLinear: [0, 0, 0],
      groundColorLinear: [0, 0, 0], intensity: 0, quality: "approximate",
    },
  };

  terrain.applyBinaryResource({ role: "terrain_mesh", cleared: true, observerGeneration: 1 }, new ArrayBuffer(0));
  const { metadata, buffer } = terrainResource(grid ?? heightGrid());
  if (!terrain.applyTileResource(metadata, buffer)) throw new Error("No s’ha carregat la tessel·la de prova");
  if (!terrain.applyTileResource({ ...metadata, tileKey: "fixture-distant", spanM: 5120 }, buffer)) {
    throw new Error("No s’ha carregat la tessel·la panoràmica de prova");
  }
  terrain.applyTileLayout({
    type: "terrain_tile_layout", observerGeneration: 1, keys: ["fixture-local"],
    residentKeys: ["fixture-local", "fixture-distant"], eastM: 0, northM: 0, radiusM: 160,
  });
  const tile = terrain.getResidentTiles()[0]!.mesh;
  const distant = terrain.getResidentTiles()[1]!.mesh;
  const castOn = tile.castShadow;
  if (!shadows.applySnapshot(lighting, 0, 0)) throw new Error("La llum lunar no s’ha aplicat");
  let time = 0;

  return {
    render(mode: Mode) {
      tile.castShadow = castOn && mode === "casts-and-receives";
      shadows.setDirectSourcesVisible(true, mode !== "no-moon");
      shadows.invalidateShadowGeometry();
      shadows.update(time += 16, camera.position);
      renderer.render(world, camera);
      if (tile.geometry.drawRange.count !== Infinity) throw new Error("No s’ha restaurat el rang de dibuix del DEM");
      const copy = document.createElement("canvas");
      copy.width = width;
      copy.height = height;
      const ctx = copy.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(renderer.domElement, 0, 0);
      function greenAtWorld(x: number, north = 0) {
        const px = Math.floor((x / 240 + 0.5) * width);
        const py = Math.floor(height / 2 - north * width / 240);
        const pcm = ctx.getImageData(px - 4, py - 4, 8, 8).data;
        return Array.from({ length: pcm.length / 4 }, (_, i) => pcm[i * 4 + 1]!)
          .reduce((a, b) => a + b, 0) / (pcm.length / 4);
      }
      const green = ctx.getImageData(0, 0, width, height).data;
      return {
        valley: grid ? greenAtWorld(-40, 75) : greenAtWorld(-30),
        slope: grid ? greenAtWorld(-80, -60) : greenAtWorld(45),
        activeShadowTile: terrain.isActiveShadowTile(metadata.tileKey),
        distantCasts: distant.castShadow,
        image: Array.from({ length: green.length / 4 }, (_, i) => green[i * 4 + 1]!),
      };
    },
  };
}

Object.assign(window, { lunarTerrainFixture: { create } });
