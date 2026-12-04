import type { CameraRigImpl } from "../CameraRigImpl";
import type { TrackingTargetResolver, ResolvedTrackingDirection } from "./TrackingTargetResolver";
import type { CelestialTargetRef } from "../../../contracts/celestial_selection_contracts";

export type TrackingState = "inactive" | "acquiring" | "tracking";

export class FocusTrackingController {
  private state: TrackingState = "inactive";
  private currentTarget: CelestialTargetRef | null = null;
  private rotateField = false;
  private fieldRotationOffsetDeg = 0;
  
  constructor(
    private readonly cameraRig: CameraRigImpl,
    private readonly resolver: TrackingTargetResolver
  ) {
    this.cameraRig.onUserInteraction(() => {
      // Cancel·lar el seguiment automàtic si l'usuari interactua (fa pan)
      if (this.state !== "inactive") {
        this.stopTracking(false);
      }
    });
  }

  public getTrackingState(): TrackingState {
    return this.state;
  }

  public getTrackingTarget(): CelestialTargetRef | null {
    return this.currentTarget;
  }

  public startTracking(target: CelestialTargetRef | null, rotateField = false, preserveFraming = false): void {
    if (!target) return;

    if (this.currentTarget === target && this.state !== "inactive") {
      this.rotateField = rotateField;
      return;
    }
    
    this.currentTarget = target;
    this.rotateField = rotateField;
    this.fieldRotationOffsetDeg = 0;
    this.state = "acquiring";
    
    const resolved = this.resolver.resolve(target);
    if (resolved) {
      const pose = this.cameraRig.pose();
      if(preserveFraming){
        this.fieldRotationOffsetDeg=pose.rollDeg-resolved.fieldRotationDeg;
        this.state='tracking';
        this.cameraRig.setTrackingState(true);
        return;
      }
      // Animem fins a l'objectiu la primera vegada
      this.cameraRig.animateTo(resolved.azimuthDeg, resolved.altitudeDeg, pose.horizontalFovDeg, 600);
      this.state = "tracking";
      this.cameraRig.setTrackingState(true);
    }
  }

  /** El seguiment continua, però ja no apunta a l'instant del clic. */
  public finishSolarSystemAcquisition(): void {
    if (this.currentTarget?.kind === "solar_system" && this.cameraRig.isAnimating()) {
      this.cameraRig.setPose(this.cameraRig.pose());
    }
  }

  public stopTracking(resetRoll = true): void {
    if (this.state !== "inactive") {
        this.state = "inactive";
        this.currentTarget = null;
        this.rotateField = false;
        this.cameraRig.setTrackingState(false);
        const pose = this.cameraRig.pose();
        if (resetRoll && pose.rollDeg !== 0) this.cameraRig.setPose({ ...pose, rollDeg: 0 });
        console.debug("MGP: [FocusTrackingController] Tracking aturat");
    }
  }

  /**
   * Called on every frame (from main loop).
   */
  public update(): void {
    if (this.state === "inactive" || !this.currentTarget) return;

    const resolved = this.resolver.resolve(this.currentTarget);
    if (!resolved) {
      return;
    }

    if (this.state === "acquiring") {
       this.state = "tracking";
       this.cameraRig.setTrackingState(true);
       const pose = this.cameraRig.pose();
       this.cameraRig.animateTo(resolved.azimuthDeg, resolved.altitudeDeg, pose.horizontalFovDeg, 600);
       return;
    }

    if (this.cameraRig.isAnimating()) {
       // Si s'està animant cap al target, no forcem la pose encara per permetre la transició suau
       return;
    }

    const pose = this.cameraRig.pose();
    // Força az/alt per seguir l'objectiu continuament
    this.cameraRig.setPose({
      ...pose,
      azimuthDeg: resolved.azimuthDeg,
      altitudeDeg: resolved.altitudeDeg,
      rollDeg: this.rotateField ? resolved.fieldRotationDeg+this.fieldRotationOffsetDeg : 0,
    });
  }
}
