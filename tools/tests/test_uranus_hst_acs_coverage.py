"""Visites ACS complementàries: el gir instrumental importa, el recompte no."""
import unittest
from unittest.mock import patch

import numpy as np

from uranus_hst_acs_coverage import Visit, choose_orbits, load_visits


class HstCoverageTests(unittest.TestCase):
    def geometry(self):
        scale = .025 / 3600
        return dict(observerAu=19.5, latitude=-12., polePa=0., ra=0., dec=0.,
                    cd=[[-scale, 0.], [0., scale]], crval=[0., 0.], crpix=[511.5, 511.5],
                    width=1024, height=1024, utc='2003-08-25T00:00:00')

    def test_visit_group_has_at_least_two_frames(self):
        g = self.geometry()
        result = load_visits({"j00001xxq":g, "j00001yyq":g, "j00002xxq":g})
        self.assertEqual(list(result), ["j00001"])
        self.assertEqual(result["j00001"].products, ["j00001xxq", "j00001yyq"])

    def test_same_roll_is_not_complementary_but_rotated_reference_is(self):
        g = self.geometry()
        radii = np.array([97000., -97000., 67300., -67300.])
        x = radii / (g["observerAu"] * 149597870.7 * np.deg2rad(.025/3600))
        y = np.zeros_like(x)
        nominal = Visit("r",[],g)
        self.assertFalse(nominal.reference_support(x,y).any())
        scale = .025 / 3600
        rotated = Visit("rotated",[],{**g,"cd":[[0.,scale],[scale,0.]]})
        self.assertTrue(rotated.reference_support(x,y).all())

    def test_selector_uses_two_distinct_reference_orbits(self):
        labels = [("t","mu",-1,0),("t","nu",1,0)]
        def two(x, y):
            return np.array([True, True])
        x, y = np.zeros(2), np.zeros(2)
        target, base, extra = [Visit(k,[],self.geometry()) for k in ("t","a","b")]
        with patch("uranus_hst_acs_coverage.science_samples", return_value=(labels,x,y,np.arange(2))), \
             patch.object(Visit,"reference_support", side_effect=two):
            result = choose_orbits([extra],[base],[target],1)
        self.assertEqual(result["baselineMin"]["t"],{"mu":0,"nu":0})
        self.assertEqual(result["selectedMin"]["t"],{"mu":1,"nu":1})
        self.assertEqual(result["selected"],["b"])
