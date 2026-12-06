"""Contractes de banda i correcció de finestra, sense cap FITS redistribuït."""
import unittest

import numpy as np

from uranus_hst_wfpc2_color import continuum_moment
from uranus_hst_wfpc2_psf import moon_stamp, slit_recovery


class Wfpc2ColourPsfTests(unittest.TestCase):
    def test_flat_albedo_is_neutral_for_two_disjoint_bands(self):
        solar = {"WAVELENGTH":np.arange(3500,7501), "FLUX":np.arange(1,4002,dtype=float)}
        for bounds in ((4200.,4500.),(6200.,6800.)):
            band = np.linspace(*bounds,45)
            result, leak = continuum_moment(band,np.ones_like(band),solar,0.,(2700,14000))
            self.assertAlmostEqual(result,1.,places=12)
            self.assertEqual(leak,0.)

    def test_red_continuum_is_brighter_in_redder_band(self):
        solar = {"WAVELENGTH":np.arange(3500,7501),"FLUX":np.ones(4001)}
        low = np.linspace(4500.,4600.,20)
        high = np.linspace(6500.,6600.,20)
        first,_ = continuum_moment(low,np.ones_like(low),solar,.15,(2700,14000))
        second,_ = continuum_moment(high,np.ones_like(high),solar,.15,(2700,14000))
        self.assertGreater(second,first)
        with self.assertRaises(ValueError):
            continuum_moment(high,np.ones_like(high),solar,.15,(5400,6510))

    def test_moon_slit_preserves_the_difference_in_pixel_scales(self):
        y,x = np.indices((75,75),dtype=float)
        signal = 5000*np.exp(-((x-36.1)**2+(y-38.4)**2)/2.8)
        scene = signal+3.+.01*x-.04*y
        mask = np.ones_like(scene,dtype=bool)
        stamp = moon_stamp(scene,mask,(36.,38.))
        self.assertLess(float(np.linalg.norm(np.array(stamp["xy"])-[36.1,38.4])),.2)
        self.assertGreater(slit_recovery(stamp,(600.,0.),1500),.9)
        self.assertLess(slit_recovery(stamp,(1800.,0.),1500),.6)
        self.assertGreater(slit_recovery(stamp,(900.,100.),1500),slit_recovery(stamp,(900.,100.),1000))
        mask[38,36] = False
        with self.assertRaises(ValueError):
            moon_stamp(scene,mask,(36.,38.))
