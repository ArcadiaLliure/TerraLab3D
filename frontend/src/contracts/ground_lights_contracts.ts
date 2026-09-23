/**
 * Contractes immutables per a la capa de llums nocturns terrestres procedimentals (Pas 7.3).
 */

export interface GroundLightPointDto {
  readonly pointId: string;
  readonly lat: number;
  readonly lon: number;
  readonly elevation: number | null;
  readonly weight: number;
  readonly size: number;
}

export interface GroundLightsCellDto {
  readonly cellId: string;
  readonly factor: number;
  readonly footprint: readonly [number, number, number, number];
  readonly points: readonly GroundLightPointDto[];
  readonly residualWeight: number;
  readonly totalProxy: number;
  readonly terrainStatus: string;
  readonly elevation: number | null;
}

export interface GroundLightsSnapshot {
  readonly type: "ground_lights_snapshot";
  readonly sourceSha256: string;
  readonly version: string;
  readonly centerLat: number;
  readonly centerLon: number;
  readonly enabled: boolean;
  readonly diagnosticOnly: boolean;
  readonly totalPoints: number;
  readonly totalProxy: number;
  readonly cells: readonly GroundLightsCellDto[];
}

export interface GroundLightsConfig {
  readonly enabled: boolean;
  readonly diagnosticOnly: boolean;
}
