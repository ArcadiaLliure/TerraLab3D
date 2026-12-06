"""No s'accepta un desplaçament si no hi ha suport en tots dos registres."""
import unittest

import numpy as np

import test_uranus_hst_wfpc2_registration as registration_fixture
from uranus_hst_wfpc2_prescreen import overlap


class PrescreenTests(unittest.TestCase):
    def setUp(self):
        image = np.zeros((300,300))
        build = registration_fixture.RegistrationTests().frame
        self.first = build(image,145,150)
        self.second = build(image,155,150)

    def test_intersection_not_union(self):
        a,b = self.first,self.second
        shift, count = overlap((a,a.support,None),(b,b.support,None))
        self.assertAlmostEqual(shift,10)
        self.assertGreater(count,48)
        b.support[:, :270] = False
        self.assertEqual(overlap((a,a.support,None),(b,b.support,None))[1],0)

    def test_identical_pointing_is_not_a_candidate(self):
        a = self.first
        self.assertEqual(overlap((a,a.support,None),(a,a.support,None)),(0,0))
