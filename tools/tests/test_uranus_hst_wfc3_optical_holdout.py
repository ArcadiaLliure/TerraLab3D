"""Comprovacions de la injecció amb PSF sobre les preses WFC3."""
import unittest

import numpy as np

from uranus_hst_wfc3_optical_holdout import PEAK_E, compare_optical, signal
from uranus_hst_wfc3_radial_holdout import RadialFrame


class OpticalHoldoutTests(unittest.TestCase):
    def test_signal_has_spread_and_keeps_requested_peak(self):
        y,x = np.meshgrid(np.linspace(-2000,2000,40),np.linspace(57_000,61_500,42),indexing="ij")
        coords = np.stack((x,y),axis=-1)
        narrow = signal(coords,np.ones((1,1)))
        blur = signal(coords,np.ones((5,5))/25)
        self.assertAlmostEqual(np.max(blur),PEAK_E)
        self.assertGreater(np.count_nonzero(blur>.1),np.count_nonzero(narrow>.1))

    def test_empty_control_is_a_rejection_not_a_flux(self):
        r = np.linspace(58_100,60_300,20)
        focal = np.stack((r,np.zeros_like(r)),axis=-1)
        f = RadialFrame(np.ones_like(r),np.ones_like(r,dtype=bool),focal)
        result = compare_optical({"t":f},"t",f.residual,f.residual,1)
        self.assertEqual(result["pixels"],20)
        self.assertIn("rejected",result)


if __name__ == "__main__":
    unittest.main()
