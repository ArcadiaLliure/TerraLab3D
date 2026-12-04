import assert from "node:assert/strict";
import { frameEphemeris } from "../view/three/EphemerisPreviewRenderer";
import type { PreviewBody } from "../contracts/ephemeris_query_contracts";

function body(id: string, ra: number, radiusDeg = 0.1): PreviewBody {
  const rad = ra * Math.PI / 180;
  return { id, direction: [Math.cos(rad), Math.sin(rad), 0], radiusDeg, distanceKm: 1000 };
}

const wrapped = frameEphemeris([[body("a", 359), body("b", 1)]]);
assert.ok(wrapped.center.x > 0.999999);
assert.ok(Math.abs(wrapped.center.y) < 1e-10);
assert.ok(wrapped.fov < 3);
assert.equal(frameEphemeris([[body("a", 178, 0.00001)]]).fov, 0.5);
assert.ok(frameEphemeris([[body("a", 2)], [body("a", 12)]]).fov > 12);
assert.throws(() => frameEphemeris([[body("a", 0), body("b", 180)]]), /massa separats/);
assert.throws(() => frameEphemeris([]), /buida/);
console.log("Enquadrament d'efemèrides: 7 comprovacions correctes.");
