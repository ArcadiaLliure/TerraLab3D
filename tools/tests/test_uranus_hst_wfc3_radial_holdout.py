"""Controls de no contaminació de la prova radial reservada."""
import unittest

import numpy as np

from uranus_hst_wfc3_radial_holdout import HELD_OUT_KM, RadialFrame, evaluate


class RadialHoldoutTests(unittest.TestCase):
    def setUp(self):
        r = np.linspace(55_000, 63_500, 1400)
        self.r = r
        self.focal = np.stack((r, np.zeros_like(r)), axis=-1)
        self.background = 5 + (r-59_250)/5000

    def frame(self, values, valid=None):
        return RadialFrame(values, np.ones_like(values, dtype=bool) if valid is None else valid, self.focal)

    def test_reserved_radii_not_used_from_any_reference(self):
        ring = (self.r >= HELD_OUT_KM[0]) & (self.r < HELD_OUT_KM[1])
        reference = self.frame(self.background + 100_000*ring)
        out = evaluate({"target": self.frame(self.background), "a":reference, "b":reference}, "target", 1)
        fit = out["byPolynomialDegree"]["1"]
        self.assertLess(fit["medianAbsCorrectedE"], 1e-3)
        self.assertAlmostEqual(fit["injected"][1]["incrementE"], 5.)

    def test_target_sidebands_are_never_used_for_training(self):
        ring = (self.r >= HELD_OUT_KM[0]) & (self.r < HELD_OUT_KM[1])
        target = self.frame(self.background + 100_000*~ring)
        reference = self.frame(self.background)
        out = evaluate({"target":target, "a":reference, "b":reference}, "target", 1)
        self.assertLess(out["byPolynomialDegree"]["1"]["medianAbsCorrectedE"], 1e-3)

    def test_rejects_missing_sideband(self):
        ref = self.frame(self.background, self.r < 60_000)
        with self.assertRaisesRegex(ValueError, "franges laterals"):
            evaluate({"target": self.frame(self.background), "a":ref, "b":ref}, "target", 1)


if __name__ == "__main__":
    unittest.main()
