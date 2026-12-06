import { lunarContrastPenalty } from "../../../domain/lunarSkyVisual";
import type { SkyVisibilityState } from "../../../contracts/sky_environment_contracts";
import { MAGNITUDE_FLUX_EXPONENT, MINIMUM_STAR_ALPHA } from "../shaders/starVisibilityConstants";

const DEG_TO_RAD = Math.PI / 180.0;

export interface StarVisibilityEvaluation {
  readonly visible: boolean;
  readonly alpha: number;
  readonly effectiveLimit: number;
  readonly linearIntensity: number;
}

/** CPU parity for atmospheric visibility; terrain occlusion is a separate policy. */
export class StarVisibilityEvaluator {
  public static readonly MINIMUM_PICKABLE_ALPHA = MINIMUM_STAR_ALPHA;

  public static evaluate(
    magnitude: number,
    altitudeDeg: number,
    state: SkyVisibilityState,
    nakedEyeResponse = false,
    direction?: { x: number; y: number; z: number },
  ): StarVisibilityEvaluation {
    const hAtmosphere = Math.max(0.0, altitudeDeg);
    const denominator = Math.sin(hAtmosphere * DEG_TO_RAD)
      + 0.50572 * Math.pow(hAtmosphere + 6.07995, -1.6364);
    const airmass = hAtmosphere >= 90.0 ? 1.0 : 1.0 / denominator;
    const extinction = state.extinctionCoefficient * (airmass - 1.0);
    const effectiveLimit = state.zenithMagnitudeLimit
      - extinction
      - state.twilightSuppression
      - (state.lunarContrast && direction
        ? lunarContrastPenalty(state.lunarContrast, direction.x, direction.y, -direction.z, state.extinctionCoefficient) : 0);

    let alpha = 0.0;
    if (magnitude < effectiveLimit - state.fadeWidthMag) {
      alpha = 1.0;
    } else if (magnitude <= effectiveLimit) {
      const t = (magnitude - effectiveLimit) / -state.fadeWidthMag;
      alpha = t * t * (3.0 - 2.0 * t);
    }
    const exponent = Math.max(-30,Math.min(30,-MAGNITUDE_FLUX_EXPONENT *
      (magnitude + extinction - (state.displayReferenceMagnitude ?? 5.8))));
    const flux = 10 ** exponent;
    return {
      visible: alpha >= this.MINIMUM_PICKABLE_ALPHA,
      alpha,
      effectiveLimit,
      // La resposta de pantalla no pot eliminar una font científicament visible.
      linearIntensity: nakedEyeResponse ? flux/(1+flux) : 1,
    };
  }
}
