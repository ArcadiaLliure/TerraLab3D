"""L'auditoria dels controls no elimina senyal de l'anell."""
import unittest

import numpy as np

from uranus_hst_wfpc2_artifacts import flag_outer_outliers


class Wfpc2ArtifactsTests(unittest.TestCase):
    def test_detects_an_impulse_and_wings_only_outside_the_protected_band(self):
        y,x = np.indices((80,80))
        pristine = (1.+.01*x+.02*y)
        data = pristine.copy()
        data[21,44] += 90
        data[20,45] += 20
        data[25,52] += 8
        data[30,12] += 100
        protected = x<35
        valid = np.ones_like(data, dtype=bool)
        flagged, details = flag_outer_outliers(data,valid,~protected,7)
        self.assertTrue(flagged[21,44] and flagged[20,45])
        self.assertFalse(flagged[30,12])
        self.assertFalse(flagged[25,53])
        self.assertEqual(details["peaks"][0]["detectorXY"],[44,21])
        np.testing.assert_array_equal(data[~flagged & protected], (pristine+np.where(
            (y==30)&(x==12),100.,0.))[~flagged & protected])

    def test_ignores_invalid_data_and_does_not_invent_gain(self):
        y,x = np.indices((60,60))
        data = np.ones_like(x,dtype=float)*4
        data[25,25] = 100
        quality = ~(x==25)
        flagged,_ = flag_outer_outliers(data,quality,y>5,15)
        self.assertFalse(flagged.any())
        with self.assertRaises(ValueError):
            flag_outer_outliers(data,quality,y>5,9)
