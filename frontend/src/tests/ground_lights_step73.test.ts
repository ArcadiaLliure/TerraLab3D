import * as THREE from "three";
import { GroundLightsLayerRenderer } from "../view/three/layers/GroundLightsLayerRenderer";
import type { GroundLightsSnapshot } from "../contracts/ground_lights_contracts";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed++;
  } else {
    failed++;
    console.error(`FAIL: ${message}`);
  }
}

const parent = new THREE.Group();
const renderer = new GroundLightsLayerRenderer(parent);

// 1. Verificació inicial
assert(renderer.root.name === "groundLightsRoot", "el root té nom identificable groundLightsRoot");
assert(parent.children.includes(renderer.root), "el root s'ha afegit correctament al parent");
assert(renderer.instanceCount === 0, "inicialment no hi ha instàncies de llum");

// 2. Aplicació de snapshot amb dades de prova (ciutat, poble, rural)
const testSnapshot: GroundLightsSnapshot = {
  type: "ground_lights_snapshot",
  sourceSha256: "test_viirs_sha256",
  version: "v1",
  centerLat: 41.387,
  centerLon: 2.170,
  enabled: true,
  diagnosticOnly: false,
  totalPoints: 5,
  totalProxy: 25.5,
  cells: [
    {
      cellId: "cell-bcn-1",
      factor: 1,
      footprint: [2.15, 41.38, 2.18, 41.40],
      points: [
        { pointId: "p1", lat: 41.385, lon: 2.165, elevation: 25.0, weight: 8.0, size: 50.0 },
        { pointId: "p2", lat: 41.389, lon: 2.172, elevation: 30.0, weight: 7.0, size: 45.0 },
      ],
      residualWeight: 2.5,
      totalProxy: 17.5,
      terrainStatus: "DEM_RESOLVED",
      elevation: 27.5,
    },
    {
      cellId: "cell-vic-1",
      factor: 1,
      footprint: [2.24, 41.92, 2.27, 41.94],
      points: [
        { pointId: "p3", lat: 41.925, lon: 2.250, elevation: 490.0, weight: 3.0, size: 40.0 },
        { pointId: "p4", lat: 41.932, lon: 2.258, elevation: 500.0, weight: 2.5, size: 40.0 },
      ],
      residualWeight: 1.0,
      totalProxy: 6.5,
      terrainStatus: "DEM_RESOLVED",
      elevation: 495.0,
    },
    {
      cellId: "cell-rural-1",
      factor: 1,
      footprint: [2.35, 41.77, 2.38, 41.79],
      points: [
        { pointId: "p5", lat: 41.775, lon: 2.365, elevation: 850.0, weight: 0.8, size: 30.0 },
      ],
      residualWeight: 0.7,
      totalProxy: 1.5,
      terrainStatus: "DEM_RESOLVED",
      elevation: 850.0,
    },
  ],
};

renderer.setAnchor({ latitudeDeg: 41.387, longitudeDeg: 2.170 });
renderer.updateSnapshot(testSnapshot);

assert(renderer.instanceCount === 5, "s'han creat exactament 5 instàncies per als punts");
assert(renderer.residualCount === 3, "s'han creat 3 instàncies residuals per a les cel·les amb residu");
assert(Math.abs(renderer.totalProxy - 25.5) < 1e-6, "el proxy total es conserva");

// 3. Control de visibilitat
renderer.setVisible(false);
assert(!renderer.root.visible, "setVisible(false) amaga el grup");
renderer.setVisible(true);
assert(renderer.root.visible, "setVisible(true) mostra el grup");

// 4. Mode diagnòstic
renderer.setDiagnosticOnly(true);
// Continua visible
assert(renderer.root.visible, "el mode diagnòstic manté visible la capa de llums");

// 5. Cicle de vida i alliberament de recursos GPU
renderer.dispose();
assert(renderer.root.children.length === 0, "dispose() buida el grup d'objectes");

console.log(`Ground lights Step 7.3 tests: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  throw new Error(`Ground lights Step 7.3 tests failed: ${failed}`);
}
