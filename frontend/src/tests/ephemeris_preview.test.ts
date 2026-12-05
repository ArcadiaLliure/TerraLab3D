import { frameEphemeris } from "../view/three/EphemerisPreviewRenderer";
import type { PreviewBody } from "../contracts/ephemeris_query_contracts";

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}
function throws(action: () => void, message: string): void {
  try { action(); } catch (error) {
    check(error instanceof Error && error.message.includes(message), message);
    return;
  }
  throw new Error(`S'esperava un error: ${message}`);
}

function body(id: string, ra: number, radiusDeg = 0.1): PreviewBody {
  const rad = ra * Math.PI / 180;
  return { id, direction: [Math.cos(rad), Math.sin(rad), 0], radiusDeg, distanceKm: 1000 };
}

const wrapped = frameEphemeris([[body("a", 359), body("b", 1)]]);
check(wrapped.center.x > 0.999999, "El camp ha d’estar centrat a RA 0°.");
check(Math.abs(wrapped.center.y) < 1e-10, "El centre ha de ser simètric a RA 0°.");
check(wrapped.fov < 3, "El pas de 359° a 1° no ha d’eixamplar el camp.");
check(frameEphemeris([[body("a", 178, 0.00001)]]).fov === 0.5, "Límit de camp mínim.");
check(frameEphemeris([[body("a", 2)], [body("a", 12)]]).fov > 12, "Cal enquadrar totes les mostres.");
throws(() => frameEphemeris([[body("a", 0), body("b", 180)]]), "massa separats");
throws(() => frameEphemeris([]), "buida");
console.log("Enquadrament d'efemèrides: 7 comprovacions correctes.");
