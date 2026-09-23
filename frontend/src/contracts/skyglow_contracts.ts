/**
 * Contractes de domini per al skyglow direccional (Pas 7.1-C).
 */

export interface SkyglowGridSpec {
  readonly nAzimuth: number;
  readonly nElevation: number;
  readonly azimuthStartDeg: number;
  readonly azimuthStepDeg: number;
  readonly elevationStartDeg: number;
  readonly elevationStepDeg: number;
  readonly azimuthConvention: string;
  readonly angleConvention: string;
}

export interface SkyglowAngularMetadata {
  readonly role: "skyglow_angular_buffer";
  readonly resourceId: "earth.skyglow.angular";
  readonly version: number;
  readonly sourceCount: number;
  readonly peakRadiance: number;
  readonly coverage: number;
  readonly emissionSourceSha256: string | null;
  readonly emissionModelVersion: number;
  readonly timestampUtc: string;
  readonly grid: SkyglowGridSpec;
}

export interface ZenithSkyQualityEstimate {
  readonly sqmZenithMagArcsec2: number;
  readonly bortleEquivalent: number;
  readonly uncalibrated: boolean;
}

export interface SkyglowStatus {
  readonly type: "skyglow_status";
  readonly phase: "computing" | "solving" | "completed" | "error";
  readonly progress: number | null;
  readonly generation: number;
  readonly message?: string;
  readonly zenithEstimate?: ZenithSkyQualityEstimate;
}
