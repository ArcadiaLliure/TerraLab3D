import * as THREE from "three";

/**
 * True when the reference ellipsoid lies between the camera and a ring point.
 * The celestial renderer places the body at a fixed distant sphere, so its rays
 * are parallel at body scale. Working in unit-ellipsoid space avoids both the
 * depth-buffer loss and the catastrophic cancellation of a distant ray quadratic.
 */
export function ringPointOccludedByPlanet(
  cameraLocal: readonly [number, number, number],
  pointLocal: readonly [number, number, number],
  planetRadiiLocal: readonly [number, number, number],
): boolean {
  const camera = cameraLocal.map(
    (component, index) => component / planetRadiiLocal[index]!,
  );
  const cameraLength = Math.hypot(camera[0]!, camera[1]!, camera[2]!);
  if (cameraLength <= Number.EPSILON) return false;
  const view = camera.map((component) => component / cameraLength);
  const point = pointLocal.map(
    (component, index) => component / planetRadiiLocal[index]!,
  );
  const distanceAlongView = point.reduce(
    (sum, component, index) => sum + component * view[index]!,
    0,
  );
  if (distanceAlongView >= 0) return false;
  const projectedRadiusSquared = point.reduce(
    (sum, component, index) => {
      const projected = component - view[index]! * distanceAlongView;
      return sum + projected * projected;
    },
    0,
  );
  return projectedRadiusSquared < 1;
}

export function createRingGeometry(inner: number, outer: number, segments: number): THREE.BufferGeometry {
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const normals = new Float32Array((segments + 1) * 2 * 3);
  const uvs = new Float32Array((segments + 1) * 2 * 2);
  const indices: number[] = [];
  for (let index = 0; index <= segments; index++) {
    const angle = index / segments * Math.PI * 2;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    for (let edge = 0; edge < 2; edge++) {
      const vertex = index * 2 + edge;
      const radius = edge === 0 ? inner : outer;
      positions.set([cosine * radius, sine * radius, 0], vertex * 3);
      normals.set([0, 0, 1], vertex * 3);
      uvs.set([edge, index / segments], vertex * 2);
    }
    if (index < segments) {
      const base = index * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}
