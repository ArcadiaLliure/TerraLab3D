import unittest

import numpy as np

from uranus_hst_wfc3_coverage import coverage_by_side


class CoverageTests(unittest.TestCase):
    def test_science_coverage_counts_both_sectors_and_honors_quality(self):
        xy=np.array([[[51000,0],[-51000,0],[51000,25000],[68000,0],[-92500,0]]])
        radius=np.hypot(xy[...,0],xy[...,1])
        valid=np.array([[True,False,True,True,True]])
        result=coverage_by_side(radius,xy,valid)
        self.assertEqual(result["epsilon"],{"plus":[1,1],"minus":[0,1]})
        self.assertEqual(result["nu"]["plus"],[1,1])
        self.assertEqual(result["mu"]["minus"],[1,1])
