"""La separació d'escales no confon anells amb fons ni omple grans forats."""
from dataclasses import replace
import unittest

import numpy as np

from uranus_hst_acs_stack import OrbitImage
from uranus_hst_acs_multiscale import fill_small_holes, multiscale_glare


class HstMultiscaleTests(unittest.TestCase):
    def test_injected_signal_is_not_used_to_learn_background(self):
        y,x = np.indices((180,180),dtype=float)
        radii = 75000+900*(x-90)
        background = 1e-6 * (2+.01*y+np.sin(x/6)*.04)
        target = OrbitImage("target",background,np.ones_like(x),radii,np.zeros_like(x),np.ones_like(x),.15,[])
        test = (radii>89000)&(radii<95000)
        delta = np.where(test, .21e-6, 0)
        # Tres referències amb el senyal desplaçat; també s'hi injecta un senyal
        # fort per provar que les màscares excloguin el flux, no només el centre.
        refs = [replace(target,name=str(i),major=radii+i*14000) for i in (0,1,3,4)]
        dirty = [replace(r,i_f=r.i_f+np.where((r.major>89000)&(r.major<95000),.9e-6,0)) for r in refs]
        first, _, _ = multiscale_glare(target,refs)
        shifted, _, _ = multiscale_glare(replace(target,i_f=background+delta),dirty)
        selected = np.isfinite(first)&np.isfinite(shifted)&test
        self.assertGreater(np.count_nonzero(selected),100)
        np.testing.assert_array_equal(shifted,first)
        np.testing.assert_allclose(((background+delta-shifted)-(background-first))[selected],delta[selected])

    def test_small_holes_only(self):
        data = np.ones((100,100))
        data[8:10,8:10] = np.nan
        data[40:65,40:65] = np.nan
        out = fill_small_holes(data)
        self.assertAlmostEqual(out[8,8],1)
        self.assertTrue(np.isnan(out[52,52]))
        self.assertEqual(out[6,6],1.)
