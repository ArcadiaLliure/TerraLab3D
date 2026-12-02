import type { ObservationSnapshotMessage } from "../../../contracts/observation_contracts";
import {activeCapture} from '../../../contracts/observation_contracts';

/** Retained screen-space summary for the active scientific instrument. */
export class ObservationHUD {
  readonly element = document.createElement("aside");
  private readonly credit=document.createElement('span');
  private diffuseCredit=false;
  private photographic=false;
  setDiffuseCredit(enabled:boolean):void {this.diffuseCredit=enabled;this.updateCredit();}
  private updateCredit():void {
    this.credit.textContent=' · ESO/S. Brunier · derivat difús relatiu';
    this.credit.hidden=!this.diffuseCredit || !this.photographic;
    if(!this.element.contains(this.credit))this.element.append(this.credit);
  }

  constructor() {
    this.element.className = "observation-hud";
    this.element.setAttribute("aria-live", "polite");
    this.element.hidden = true;
  }

  mount(container: HTMLElement): void {
    container.appendChild(this.element);
  }

  present(snapshot: ObservationSnapshotMessage): void {
    this.element.hidden = snapshot.mode === "eye";
    this.element.dataset["mode"] = snapshot.mode;
    const capture=activeCapture(snapshot);
    this.photographic=capture!==null;
    if (capture) {
      const field = snapshot.field;
      const limit = snapshot.photographicPreview?.estimatedLimitMagnitude;
      this.element.textContent = field && limit !== undefined
        ? `${snapshot.mode==='telescope'?'TELESCOPI · FOTO':'CÀMERA'}  ${field.widthDeg.toFixed(2)}° × ${field.heightDeg.toFixed(2)}°  ·  mlim ${limit.toFixed(2)} · ${capture.frameCount??1} × ${capture.exposureSeconds} s`
        : "CÀMERA";
      this.updateCredit();return;
    }
    if (snapshot.mode === "telescope") {
      const metrics = snapshot.metrics;
      this.element.textContent = `TELESCOPI  ${metrics.magnification?.toFixed(1)}×  ·  pupil·la ${metrics.exitPupilMm?.toFixed(1)} mm  ·  camp ${metrics.trueFovDeg?.toFixed(2)}°`;
    }
    this.updateCredit();
  }

  dispose(): void {
    this.element.remove();
  }
}
