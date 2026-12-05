export type EphemerisChannel = "search" | "inspection" | "preview" | "overview-events" | "overview-eclipses";
export interface EphemerisFixedActor {
  readonly id: string;
  readonly raDeg: number;
  readonly decDeg: number;
}
interface QueryInterval {
  readonly startUtc: string;
  readonly endUtc: string;
  readonly offset?: number;
  readonly limit?: number;
}
export type EphemerisQuery = QueryInterval & (
  | { readonly mode: "pair"; readonly bodyA: string; readonly bodyB?: string; readonly fixed?: EphemerisFixedActor; readonly kind: string; readonly thresholdDeg?: number }
  | { readonly mode: "discover"; readonly kind: string; readonly actor?: string; readonly notableOnly?: boolean; readonly includeDaytimeLunarOccultations?: boolean }
  | { readonly mode: "eclipse"; readonly kind: string; readonly visibleOnly: boolean; readonly includeTerrainHiddenTotal?: boolean; readonly classification?: string }
  | { readonly mode: "body"; readonly body: string }
  | { readonly mode: "preview"; readonly actors: readonly string[]; readonly animated: boolean }
);
export type EphemerisQueryRequest = EphemerisQuery & {
  readonly type: "query_ephemeris_events";
  readonly requestId: string;
  readonly channel: EphemerisChannel;
};
export interface EphemerisCancelRequest {
  readonly type: "cancel_ephemeris_query";
  readonly requestId: string;
  readonly channel: EphemerisChannel;
}
export interface EclipseAppearance {
  readonly occluderRadiusRatio: number;
  readonly centerOffsetRatio: number;
  readonly positionAngleDeg: number;
  readonly sunAltitudeDeg?: number;
}
export interface EphemerisRow {
  readonly kind: string;
  readonly utc: string;
  readonly actors: readonly string[];
  readonly actorNames?: readonly string[];
  readonly fixedActors?: readonly EphemerisFixedActor[];
  readonly localUtc?: string;
  readonly localEndsUtc?: string;
  readonly globalUtc?: string;
  readonly eclipseDurationSeconds?: number;
  readonly eclipseTotalitySeconds?: number;
  readonly eclipseObscuration?: number;
  readonly eclipseAppearance?: EclipseAppearance;
  readonly localClassification?: string;
  readonly visibleClassification?: string;
  readonly totalityTerrainOccluded?: boolean;
  readonly navigationUtc?: string;
  readonly localVisibility?: "visible" | "not-local" | "terrain-occluded-total" | "below-horizon" | "outside-range" | "unavailable";
  readonly source?: string;
  readonly value: number | null;
  readonly unit: "deg" | "km" | null;
  readonly resolutionSeconds: number;
  readonly classification?: string;
  readonly visible?: boolean;
  readonly visibilityBasis?: "terrain-sampled" | "geometric" | "unavailable";
  readonly contacts?: readonly { readonly name: string; readonly utc: string; readonly visible?: boolean | null }[];
  readonly visibleSpans?: readonly { readonly startUtc: string; readonly endUtc: string }[];
  readonly daylight?: boolean | null;
  readonly solarContrast?: "estimated" | "geometry-only";
  readonly navigationBody?: string;
}
export interface PreviewBody {
  readonly id: string;
  readonly direction: readonly [number, number, number];
  readonly radiusDeg: number;
  readonly distanceKm: number;
}
export type EphemerisQueryResult = { readonly type: "ephemeris_query_result"; readonly requestId: string } & (
  | { readonly status: "ok"; readonly rows: readonly EphemerisRow[]; readonly nextOffset?: number | null; readonly kernelGeneration: string; readonly reference?: string; readonly catalogAvailable?: boolean; readonly stellarCatalogAvailable?: boolean; readonly terrainCoverage?: "partial"; readonly unavailableActors?: readonly string[]; readonly frames?: readonly (readonly PreviewBody[])[] }
  | { readonly status: "invalid" | "unavailable" | "stale" | "error"; readonly message: string }
);
