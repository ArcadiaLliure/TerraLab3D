import unittest

import numpy as np

import test_uranus_hst_wfpc2_registration as registration_fixture
from uranus_hst_wfc3_holdout import predict


class HoldoutTests(unittest.TestCase):
    def setUp(self):
        image = np.zeros((300,300))
        make = registration_fixture.RegistrationTests().frame
        self.frames = {name:make(image,150,150) for name in ("target","a","b")}
        mask = self.frames["target"].support
        self.prepared = {name:(np.full_like(image,level),mask)
                         for name,level in (("target",10),("a",0),("b",4))}

    def test_target_is_not_used_to_predict_itself(self):
        score = predict(self.frames,self.prepared,"target")
        self.assertEqual(score["noTemplate"]["medianAbsElectrons"],10)
        self.assertAlmostEqual(score["detector"]["medianAbsElectrons"],8)
        self.assertAlmostEqual(score["sky"]["medianAbsElectrons"],8)

    def test_invalid_reference_is_not_a_zero(self):
        _, good = self.prepared["b"]
        self.prepared["b"] = self.prepared["b"][0],np.zeros_like(good)
        self.assertIn("rejected",predict(self.frames,self.prepared,"target"))
