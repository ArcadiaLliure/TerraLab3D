import {
  CircleGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from "three";
import type { PreviewBody } from "../../contracts/ephemeris_query_contracts";

const colors: Record<string, number> = { sun: 0xffc76a, moon: 0xa2abbf, mars: 0xe48d6d, venus: 0xffeed4 };
const RAD = Math.PI / 180;
const ASPECT = 2;

/** Vector unitari: evita discontinuïtats de 0°/360° i un centre degenerat en oposició. */
export function frameEphemeris(frames: readonly (readonly PreviewBody[])[]): { center: Vector3; fov: number } {
  const bodies = frames.flat();
  const first = bodies[0];
  if (!first) throw new Error("Previsualització buida");
  const center = new Vector3();
  for (const body of bodies) center.add(new Vector3(...body.direction));
  if (center.lengthSq() < 1e-10) center.fromArray(first.direction);
  center.normalize();
  const extent = Math.max(...bodies.map(body => center.angleTo(new Vector3(...body.direction)) / RAD + body.radiusDeg));
  if (!Number.isFinite(extent) || extent > 75) throw new Error("Actors massa separats per a un únic camp");
  return { center, fov: Math.max(0.5, extent * 2.4) };
}

/** Escena geomètrica independent; no accepta càmera ni escena principals. */
export function renderEphemerisFrames(frames: readonly (readonly PreviewBody[])[]): string[] {
  const { center, fov } = frameEphemeris(frames);
  const scene = new Scene();
  const camera = new PerspectiveCamera(fov, ASPECT, 0.1, 150);
  if (Math.abs(center.z) < 0.99) camera.up.set(0, 0, 1);
  camera.lookAt(center);
  const canvas = document.createElement("canvas");
  const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  const geometry = new CircleGeometry(1, 48);
  const materials = new Map<string, MeshBasicMaterial>();
  renderer.setSize(240, 120, false);
  renderer.setClearColor(0x0b111e);
  try {
    const images = [];
    for (const frame of frames) {
      if (renderer.getContext().isContextLost()) throw new Error("Context WebGL perdut");
      scene.clear();
      // Llunyà primer. La distància astronòmica només decideix l'ordre de dibuix.
      const ordered = [...frame].sort((a, b) => b.distanceKm - a.distanceKm);
      for (const [order, body] of ordered.entries()) {
        let material = materials.get(body.id);
        if (!material) {
          material = new MeshBasicMaterial({ color: colors[body.id] ?? 0xd8dcd8, depthTest: false, depthWrite: false });
          materials.set(body.id, material);
        }
        const disc = new Mesh(geometry, material);
        disc.position.fromArray(body.direction).normalize().multiplyScalar(5);
        disc.lookAt(0, 0, 0);
        // No engrandim els discos; els marcadors visuals no són fotografia.
        disc.scale.setScalar(Math.tan(body.radiusDeg * RAD) * 5);
        disc.renderOrder = order;
        scene.add(disc);
      }
      renderer.render(scene, camera);
      images.push(canvas.toDataURL("image/png"));
    }
    return images;
  } finally {
    scene.clear();
    geometry.dispose();
    for (const material of materials.values()) material.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
