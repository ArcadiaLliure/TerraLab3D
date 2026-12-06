"""El fons s'aprèn del disc, mai dels anells ni de les anses de control."""
import unittest

import numpy as np
from scipy.signal import fftconvolve

from uranus_hst_wfpc2_diffraction import centered_kernel, disc_basis, planet_prediction


class Wfpc2DiffractionTests(unittest.TestCase):
    def test_normalizes_and_centers_even_tinytim_grid(self):
        raw = np.zeros((8,8))
        raw[4,4] = 10
        result = centered_kernel(raw)
        self.assertEqual(result.shape,(7,7))
        self.assertEqual(result[3,3],1.)
        with self.assertRaises(ValueError):
            centered_kernel(-raw)

    def test_fit_does_not_absorb_injected_ring(self):
        y,x = np.indices((112,112),dtype=float)
        basis,r = disc_basis((x-55.4)*.03,(y-55.0)*.03,.71,.67,23.)
        dy,dx = np.indices((41,41),dtype=float)-20
        kernel = centered_kernel((1+(dx*dx+dy*dy)/2)**-1.6)
        source = np.tensordot([1800,1200,900,450],basis,axes=1)
        measured = fftconvolve(source,kernel,mode="same")
        ring_unblurred = (abs(r-1.8)<.065)*.8
        ring = fftconvolve(ring_unblurred,kernel,mode="same")
        mask = np.ones_like(r,dtype=bool)
        mask[54:56,43:47] = False
        estimate, stats = planet_prediction(measured,mask,basis,r,kernel)
        with_ring,_ = planet_prediction(measured+ring,mask,basis,r,kernel)
        self.assertLess(stats["discRelativeMedianAbsoluteError"],1e-6)
        near_ring = abs(r-1.8)<.1
        np.testing.assert_allclose(estimate[near_ring],measured[near_ring],atol=1e-6)
        np.testing.assert_allclose((measured+ring-with_ring)[near_ring],ring[near_ring],
                                   atol=.0005,rtol=.01)

    def test_does_not_fit_from_external_signal_alone(self):
        y,x = np.indices((60,60),dtype=float)
        basis,r = disc_basis((x-30)*.04,(y-30)*.04,.7,.67,0)
        with self.assertRaises(ValueError):
            planet_prediction(r,r>1,basis,r,centered_kernel(np.ones((3,3))))
