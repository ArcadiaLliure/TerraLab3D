export type EphemerisChannel = "search" | "inspection" | "preview";
export interface EphemerisFixedActor {
  readonly id: string;
  readonly raDeg: number;
  readonly decDeg: number;
}
interface QueryInterval {
  readonly startUtc: string;
  readonly endUtc: string;
  readonly offset?: number;
}
export type EphemerisQuery = QueryInterval & (
  | { readonly mode: "pair"; readonly bodyA: string; readonly bodyB?: string; readonly fixed?: EphemerisFixedActor; readonly kind: string; readonly thresholdDeg?: number }
  | { readonly mode: "eclipse"; readonly kind: string; readonly visibleOnly: boolean }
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
export interface EphemerisRow {
  readonly kind: string;
  readonly utc: string;
  readonly actors: readonly string[];
  readonly value: number | null;
  readonly unit: "deg" | "km" | null;
  readonly resolutionSeconds: number;
  readonly classification?: string;
  readonly visible?: boolean;
  readonly visibilityBasis?: "terrain-sampled" | "geometric";
  readonly contacts?: readonly { readonly name: string; readonly utc: string }[];
}
export interface PreviewBody {
  readonly id: string;
  readonly direction: readonly [number, number, number];
  readonly radiusDeg: number;
  readonly distanceKm: number;
}
export type EphemerisQueryResult = { readonly type: "ephemeris_query_result"; readonly requestId: string } & (
  | { readonly status: "ok"; readonly rows: readonly EphemerisRow[]; readonly nextOffset?: number | null; readonly kernelGeneration: string; readonly reference?: string; readonly frames?: readonly (readonly PreviewBody[])[] }
  | { readonly status: "invalid" | "unavailable" | "stale" | "error"; readonly message: string }
);
