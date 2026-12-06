"""Registre i resta de llum dispersada amb suports verificables."""
import unittest

import numpy as np
from scipy.ndimage import shift

from uranus_hst_acs_stack import OrbitImage, align_glare, detector_glare, masked_translate, planetocentric_latitude


class HstOrbitStackTests(unittest.TestCase):
    def test_opening_is_planetocentric_and_keeps_sign(self):
        axes = {"equator": 25559, "pole": 24973}
        # Producte escalar independent entre el pol IAU i la línia de visió
        # ICRF de j8oa02gxq, amb el signe de l'observador vist des del cos.
        self.assertAlmostEqual(planetocentric_latitude(-17.388388, axes), -16.64473319, places=5)
        self.assertEqual(planetocentric_latitude(0, axes), 0)
        self.assertAlmostEqual(planetocentric_latitude(90, axes), 90)

    def test_mask_excludes_any_interpolation_from_invalid_pixel(self):
        image=np.arange(36,dtype=float).reshape((6,6))
        image[2,2]=np.nan
        samples=masked_translate(image,np.array([1.5,1.5,4.]),np.array([1.5,3.5,0.]))
        self.assertTrue(np.isnan(samples[0]))
        self.assertAlmostEqual(samples[1],12.5)
        self.assertAlmostEqual(samples[2],24.)

    def test_relative_registration_tracks_known_displacement(self):
        y,x = np.indices((480,480),dtype=float)
        cx,cy=239.5,240.2
        data=8e-17*(1+((x-cx)**2+(y-cy)**2)/800)**-1.6
        shifted=shift(data,[-.7,1.4],order=1,mode="nearest")*1.12
        shifted[200:210,340:350]=np.nan
        registered,residual=align_glare(data,shifted,(cx,cy))
        np.testing.assert_allclose(registered,[cx+1.4,cy-.7],atol=.02)
        self.assertLess(residual,.0001)

    def test_psf_excludes_target_and_masked_ring_pixels(self):
        y,x = np.indices((100,100),dtype=float)
        truth=np.ones_like(y)*(.1+y*.001)
        radii=np.full_like(truth,76000)
        def orbit(name,signal,r):
            return OrbitImage(name,signal,np.ones_like(signal),r,np.zeros_like(r),np.ones_like(r),.6,[])
        actual=truth.copy();actual[40,50] += .005
        radii_target=radii.copy();radii_target[40,50]=94000
        target=orbit("test",actual,radii_target)
        corrupt = truth.copy();corrupt[40,50] += .4
        radii_ref=radii.copy();radii_ref[40,50]=94000
        refs=[target,orbit("mask",corrupt,radii_ref),orbit("a",truth/2,radii),orbit("b",truth*2,radii)]
        model,support,scales=detector_glare(target,refs)
        self.assertNotIn("test",scales)
        self.assertEqual(support[40,50],2)
        self.assertAlmostEqual(actual[40,50]-model[40,50],.005)
        unsupported,_,_=detector_glare(target,refs[:-1])
        self.assertTrue(np.isnan(unsupported[40,50]))
