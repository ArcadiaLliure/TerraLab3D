"""Comprovacions geomètriques independents del senyal dels FITS d'Urà."""
import unittest

from astropy.wcs import Sip, WCS
import numpy as np

from uranus_hst_ansae import Projection, ansa_profile, detector_solid_angles, moon_wing_centroid


class UranusHstAnsaeTests(unittest.TestCase):
    def test_intersection_matches_forward_projection_both_openings(self):
        for opening in (-30, 30, 89.9):
            b, pa = np.deg2rad([opening, 27])
            distance = 2.85e9
            major, minor = np.array([51000., -51000.]), 15000.
            depth = distance + minor * np.cos(b)
            east = (np.cos(pa) * major + np.sin(pa) * minor * np.sin(b)) / depth
            north = (-np.sin(pa) * major + np.cos(pa) * minor * np.sin(b)) / depth
            actual = Projection(distance, opening, 27).ring_plane(east, north)
            np.testing.assert_allclose(actual, [major, [minor, minor]], atol=1e-8, rtol=0)
        with self.assertRaisesRegex(ValueError, "no resoluble"):
            Projection(distance, 0, 27).ring_plane(east, north)

    def test_sky_angle_at_pixel_and_local_sip_variation(self):
        wcs = WCS(naxis=2)
        wcs.wcs.ctype = ["RA---TAN-SIP", "DEC--TAN-SIP"]
        wcs.wcs.crval = [359.999999, 40]
        wcs.wcs.cdelt = [-0.025 / 3600, 0.025 / 3600]
        wcs.wcs.crpix = [4, 4]
        a, b = np.zeros((3, 3)), np.zeros((3, 3))
        a[2, 0] = 0.01
        wcs.sip = Sip(a, b, None, None, wcs.wcs.crpix)
        area = detector_solid_angles(wcs, (7, 7))
        self.assertAlmostEqual(area[3, 3] / np.deg2rad(0.025 / 3600)**2, 1, places=7)
        self.assertAlmostEqual(area[3, 5] / area[3, 3], 1.04, places=7)

    def test_moon_centroid_ignores_saturated_core_and_masked_outlier(self):
        y, x = np.indices((41, 41), dtype=float)
        cx, cy = 19.2, 20.7
        r = (x-cx)**2+(y-cy)**2
        data = 200 + x + 3*y + 20000 * (1+r/5)**-2.5
        dq = np.zeros_like(data)
        dq[r < 2] = 256
        dq[20,28] = 1
        data[dq != 0] = 5e5
        np.testing.assert_allclose(moon_wing_centroid(data,dq,(19.,21.)), [cx,cy], atol=1e-4)
        with self.assertRaisesRegex(ValueError,"vora"):
            moon_wing_centroid(data,dq,(5.,9.))

    def test_mask_area_weight_and_independent_sides(self):
        profile = ansa_profile(np.array([10., 11., 11., -10., -11., -11.]),
                               np.array([0., 0., 0., 0., 0., 10.]), np.array([1., 3., 1., 5., 5., 5.]),
                               np.array([1., 5., np.nan, -2., 2., 100.]), np.ones(6), [9., 12., 15.])
        plus, minus = profile["plus"][0], profile["minus"][0]
        self.assertEqual(plus["mean"], 4)
        self.assertEqual(minus["mean"], 0)
        self.assertAlmostEqual(plus["detectorSigmaOnly"], np.sqrt(10) / 4)
        self.assertAlmostEqual(plus["validSolidAngleFractionOfDetectorSamples"], 0.8)
        self.assertIsNone(profile["plus"][1]["mean"])
