import type { RingRadialProfile } from "../domain/planetRingRadialProfile";

/** Mostra topocèntrica simultània amb un SolarSystemSnapshot.
 * Els perfils contenen radiància I/F en V per a aquesta geometria, no τ normal.
 * Els ajustos d'arxiu no validats no són mostres de visualització.
 */
export interface UranusRingPhotoSample {
  readonly schema: "terralab.uranus-ring-photo.v1";
  readonly status: "validated";
  readonly band: "V";
  readonly provenance: string;
  readonly timestampUtc: string;
  readonly observerGeneration: number;
  readonly heliocentricDistanceAu: number;
  readonly sunDirectionENU: readonly [number, number, number];
  readonly components: readonly UranusRingPhotoComponent[];
}

export interface UranusRingPhotoComponent {
  readonly id: string;
  /** Marc focal de l'anell: X al periàpside, Z al pol de la solució PDS. */
  readonly focalToENUQuaternion: readonly [number, number, number, number];
  readonly semiMajorKm: number;
  readonly eccentricity: number;
  /** Perfil d'I/F, en radi equivalent a l'apoàpside/periàpside corregit (semieix). */
  readonly radiance: RingRadialProfile;
  /** Si existeix, el model validat interpola amplada i integral amb cos(anomalia). */
  readonly radianceAtApoapsis?: RingRadialProfile;
}
