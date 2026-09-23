export interface CameraPose {
  readonly azimuthDeg: number;
  readonly altitudeDeg: number;
  readonly horizontalFovDeg: number;
  readonly rollDeg: number;
}

export interface CameraRig {
  pose(): CameraPose;
  setPose(pose: CameraPose): void;
  setFlightPose?(eastM: number, northM: number, upM: number, azDeg?: number, altDeg?: number): void;
  orbit(deltaAzimuthDeg: number, deltaAltitudeDeg: number): void;
  zoomTo(horizontalFovDeg: number): void;
  resize(widthPx: number, heightPx: number): void;
  updateMatrices(): void;
  setTrackingState(isTracking: boolean): void;
}
