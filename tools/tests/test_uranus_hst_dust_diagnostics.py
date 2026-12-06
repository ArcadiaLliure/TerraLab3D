"""Prova que l'ajust fora de banda no absorbeix un senyal difús de control."""
import unittest

import numpy as np

from uranus_hst_dust_diagnostics import fit_wings


class DustBackgroundTest(unittest.TestCase):
    def test_synthetic_sky_halo_does_not_fit_on_band(self):
        r,a = (x.reshape(-1) for x in np.meshgrid(np.linspace(45,115,150),np.linspace(-.30,.30,48)))
        rr = np.log(r/80)
        expected = np.exp(-5 - 2*rr + .16*rr**2 + a*(.21+rr) + .12*a**2)
        band = (r>=86)&(r<=103)
        contrast = 1e-5 * np.maximum(0,(1-np.abs(r-94.5)/8.5))
        image = expected + contrast
        image[::130] *= 3 # fonts puntuals que no han de governar el fons
        recovered,_ = fit_wings(r,a,image,~band,2)
        np.testing.assert_allclose(recovered,expected,rtol=1e-8,atol=1e-10)
        keep = np.arange(len(image)) % 130 != 0
        self.assertAlmostEqual(np.sum((image-recovered)[band&keep]), np.sum(contrast[band&keep]),places=9)
