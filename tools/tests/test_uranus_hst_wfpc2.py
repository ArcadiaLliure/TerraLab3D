"""Proves de la reducció WFPC2 amb dades sintètiques de flux conegut."""
import unittest

import numpy as np

from uranus_hst_wfpc2 import focal_coordinates, integrated_ansa, solar_equivalent_flam


class Wfpc2BandTests(unittest.TestCase):
    def test_solar_weight_is_for_photon_counts(self):
        waves = np.array([4000., 5000., 6000.])
        solar_flux = np.array([1., 1., 2.])
        self.assertAlmostEqual(solar_equivalent_flam(waves,np.ones(3),waves,solar_flux),1.3)
        with self.assertRaisesRegex(ValueError,"compatibles"):
            solar_equivalent_flam(waves,np.ones(3),waves+1,solar_flux)

    def test_face_on_focal_coordinates(self):
        transform = np.array([[0,1,0],[0,0,1],[1,0,0]])
        p, mu = focal_coordinates(np.array([.01,-.02]),np.array([.02,.04]),0,0,1e6,transform)
        np.testing.assert_allclose(p,[[10000,20000,0],[-20000,40000,0]])
        self.assertTrue(np.all(mu < 1))

    def test_preserves_distinct_side_flux_after_baseline_subtraction(self):
        x = np.arange(-4450.,4451.,100.)
        offsets = np.concatenate((x,x))
        direction = np.column_stack((np.concatenate((np.ones_like(x),-np.ones_like(x))), np.zeros(2*len(x)),np.zeros(2*len(x))))
        flat = .001 + offsets*1e-8
        bump = np.abs(offsets) < 251
        intensity = flat + np.where(bump,np.where(direction[:,0]>0,.002,.001),0)
        a = integrated_ansa(direction,np.ones(len(offsets),bool),np.ones(len(offsets)),intensity,
                            np.full(len(offsets),.5),offsets)
        self.assertAlmostEqual(a["plus"]["normalEquivalentWidthKmByHalfWindowKm"]["1500"],.6,places=3)
        self.assertAlmostEqual(a["minus"]["normalEquivalentWidthKmByHalfWindowKm"]["1500"],.3,places=3)
