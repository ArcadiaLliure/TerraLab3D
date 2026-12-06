"""Trasllat radial del fons fora dels anells amb una presa i una banda reservades."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np


SIDE_BANDS_KM = ((55_000, 57_500), (61_000, 63_500))
HELD_OUT_KM = (58_000, 60_500)
CENTER_KM = 59_250
SIGMA_KM = 400
AMPLITUDES_E = (2., 5., 10.)


@dataclass(frozen=True)
class RadialFrame:
    residual: np.ndarray
    valid: np.ndarray
    focal: np.ndarray

    def sector(self, sign):
        x, y = self.focal[..., 0], self.focal[..., 1]
        return (np.hypot(x, y), self.valid & np.isfinite(self.residual)
                & (sign*x > 0) & (np.abs(y) < np.tan(np.deg2rad(14))*np.abs(x)))


def train(frame, sign, degree):
    """Mediana per subfranja; cadascuna té el mateix pes independentment de n."""
    r, keep = frame.sector(sign)
    xx, zz = [], []
    for lo, hi in SIDE_BANDS_KM:
        for edge in range(lo, hi, 500):
            at = keep & (r >= edge) & (r < edge + 500)
            if np.count_nonzero(at) < 10:
                continue
            xx.append(np.median((r[at]-CENTER_KM)/1000))
            zz.append(np.median(frame.residual[at]))
    if sum(x < 0 for x in xx) < 4 or sum(x > 0 for x in xx) < 4:
        raise ValueError("No hi ha prou mostres a les dues franges laterals")
    return np.polynomial.polynomial.polyfit(xx, zz, degree)


def evaluate(frames, target_id, sign):
    """Ni la presa reservada ni la franja radial reservada entren a l'ajust."""
    if len(frames) < 3 or sign not in (-1, 1):
        raise ValueError("Calen dos testimonis independents i una ansa definida")
    target = frames[target_id]
    r, keep = target.sector(sign)
    test = keep & (r >= HELD_OUT_KM[0]) & (r < HELD_OUT_KM[1])
    if np.count_nonzero(test) < 100:
        raise ValueError("No hi ha prou píxels vàlids a la zona reservada")
    u = (r[test]-CENTER_KM)/1000
    template = np.exp(-.5*((r[test]-CENTER_KM)/SIGMA_KM)**2)
    raw = target.residual[test]
    norm = np.dot(template, template)
    results = {}
    for degree in (1, 2):
        predictions = [np.polynomial.polynomial.polyval(u, train(frame, sign, degree))
                       for key, frame in frames.items() if key != target_id]
        estimate = np.median(predictions, axis=0)
        corrected = raw - estimate

        def amplitude(residual):
            return float(np.dot(residual, template)/norm)

        base = amplitude(corrected)
        results[str(degree)] = {
            "medianAbsNoTemplateE": float(np.median(np.abs(raw))),
            "medianAbsCorrectedE": float(np.median(np.abs(corrected))),
            "medianSignedCorrectedE": float(np.median(corrected)),
            "falseTemplateAmplitudeE": base,
            "injected": [
                {"expectedE": n, "absoluteRecoveredE": amplitude((raw+n*template)-estimate),
                 "incrementE": amplitude((raw+n*template)-estimate)-base}
                for n in AMPLITUDES_E
            ],
        }
    return {"pixels": int(test.sum()), "byPolynomialDegree": results}
