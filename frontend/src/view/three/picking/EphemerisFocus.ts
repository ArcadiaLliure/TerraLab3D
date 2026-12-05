import type { CelestialTargetRef } from "../../../contracts/celestial_selection_contracts";
import type { EphemerisRow } from "../../../contracts/ephemeris_query_contracts";

export interface EphemerisFocusMember {
  readonly target: CelestialTargetRef;
  readonly label: string;
}

const MOVING_LABELS: Readonly<Record<string, string>> = {
  sun: "Sol", moon: "Lluna", mercury: "Mercuri", venus: "Venus", mars: "Mart",
  jupiter: "Júpiter", saturn: "Saturn", uranus: "Urà", neptune: "Neptú", pluto: "Plutó",
};

export function ephemerisFocusMembers(event: EphemerisRow | undefined): readonly EphemerisFocusMember[] {
  // Els eclipsis ja tenen una navegació específica i centren el disc corresponent.
  if (!event || event.kind.startsWith("eclipse-")) return [];
  return event.actors.flatMap((id, index): EphemerisFocusMember[] => {
    const fixed = event.fixedActors?.find(actor => actor.id === id);
    const label = event.actorNames?.[index] ?? MOVING_LABELS[id] ?? id;
    if (fixed && Number.isFinite(fixed.raDeg) && Number.isFinite(fixed.decDeg)) {
      return [{ target: { kind: "coordinate", raDeg: fixed.raDeg, decDeg: fixed.decDeg, frame: "J2000" }, label }];
    }
    return Object.hasOwn(MOVING_LABELS, id) ? [{ target: { kind: "solar_system", bodyId: id }, label }] : [];
  });
}
