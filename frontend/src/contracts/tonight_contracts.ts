export type TonightSector = "all" | "N" | "NE" | "E" | "SE" | "S" | "SO" | "O" | "NO";

export type TonightObjectKind =
  | "galaxy" | "nebula" | "open_cluster" | "globular_cluster"
  | "cluster_nebula" | "stellar_association" | "other";

export interface TonightRecommendation {
  readonly id: string;
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly kind: TonightObjectKind;
  readonly magnitudeV: number | null;
  readonly majorAxisArcmin: number | null;
  readonly startUtc: string;
  readonly endUtc: string;
  readonly peakUtc: string;
  readonly peakAltitudeDeg: number;
  readonly score: number;
  readonly raDeg: number;
  readonly decDeg: number;
  readonly horizon: "real" | "fallback_astronomical";
}

export interface TonightRequest {
  readonly type: "request_tonight_recommendations";
  readonly requestId: string;
  readonly sector: TonightSector;
  readonly useTerrain: boolean;
}

export interface TonightCancelRequest {
  readonly type: "cancel_tonight_recommendations";
}

export interface TonightResult {
  readonly type: "tonight_recommendations_result";
  readonly requestId: string;
  readonly status: "ok" | "no_night" | "catalog_missing" | "error";
  readonly objects: readonly TonightRecommendation[];
  readonly observer?: {
    readonly latitudeDeg: number;
    readonly longitudeDeg: number;
    readonly elevationM: number;
    readonly referenceUtc: string;
  };
  readonly nightStartUtc?: string;
  readonly nightEndUtc?: string;
  readonly hasInsufficientData?: boolean;
}
