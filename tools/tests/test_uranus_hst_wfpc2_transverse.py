"""Verifica el fons extern sense permetre que l'ajust aprengui l'ansa."""
import unittest

import numpy as np

from uranus_hst_wfpc2 import integrated_ansa
from uranus_hst_wfpc2_transverse import transverse_residual


class TransverseTests(unittest.TestCase):
    def setUp(self):
        radial_grid = np.arange(-4450., 4500., 100.)
        angle_grid = np.arange(-29.5, 30., 1.)
        self.radial, angle = np.meshgrid(radial_grid, angle_grid, indexing="ij")
        angle = np.concatenate((angle,angle),axis=1)
        self.radial = np.concatenate((self.radial,self.radial),axis=1)
        sign = np.where(np.arange(angle.shape[1])[None,:] < len(angle_grid), 1,-1)
        rad = 57000+self.radial
        self.xy = np.stack((rad*np.cos(np.deg2rad(angle))*sign,rad*np.sin(np.deg2rad(angle))),axis=-1)
        self.angle = angle
        self.valid = np.ones_like(angle,dtype=bool)
        x, y = self.radial/2700, angle/14
        self.background = .002+.0004*x+.0003*y+.001*x*x-.00025*x*y+.00004*y*y
        self.injected = np.where((abs(self.radial) < 260) & (abs(angle) < 14),.001,0.)

    def test_smooth_background_removed_but_signal_preserved(self):
        y, stats = transverse_residual(self.xy,self.radial,self.valid,self.background+self.injected)
        for side in ("plus","minus"):
            self.assertGreater(stats[side]["trainingPixels"],200)
        target = (abs(self.angle)<14) & (abs(self.radial)<2700)
        np.testing.assert_allclose(y[target],self.injected[target],atol=2e-10)
        unit = np.ones_like(self.radial)
        measured = integrated_ansa(self.xy,self.valid,unit,y,unit,self.radial)
        expected = integrated_ansa(self.xy,self.valid,unit,self.injected,unit,self.radial)
        for side in ("plus","minus"):
            key = "normalEquivalentWidthKmByHalfWindowKm"
            self.assertAlmostEqual(measured[side][key]["1500"],expected[side][key]["1500"],places=7)

    def test_refuses_missing_flank(self):
        with self.assertRaisesRegex(ValueError,"manca suport"):
            transverse_residual(self.xy,self.radial,self.valid & (self.angle<14),self.background)

    def test_robust_against_one_unflagged_flank_contaminant(self):
        noisy = self.background.copy()
        idx = np.nonzero((abs(self.radial)<200)&(self.angle>14)&(self.angle<28))
        noisy[idx[0][0],idx[1][0]] += 1
        output,_ = transverse_residual(self.xy,self.radial,self.valid,noisy)
        central = (abs(self.angle)<14) & (abs(self.radial)<2700)
        self.assertLess(float(np.max(abs(output[central]))),2e-5)
