"""Intersecció focal i integració de l'I/F normal de Voyager ISS."""
import unittest

import numpy as np

from uranus_voyager_projection import equivalent_width_profiles, orbital_axis_at_point, project_ring_pixel


class VoyagerProjectionTests(unittest.TestCase):
    def test_intersects_the_plane_and_keeps_focal_periapse(self):
        points = project_ring_pixel(np.array([0, 1, 2]), np.ones(3), (3, 3), (0.1, 0.1),
                                    np.eye(3), np.array([3, 4, 10]))
        np.testing.assert_allclose(points, [[-4, -4, 0], [-3, -4, 0], [-2, -4, 0]])
        # a=10, e=0.1, radi als dos àpsides: 9 i 11 km.
        np.testing.assert_allclose(orbital_axis_at_point(np.array([[9, 0, 0], [-11, 0, 0]]), 0.1), [10, 10])
        self.assertTrue(np.all(np.isnan(project_ring_pixel(np.ones(3), np.ones(3), (3, 3), (0.1, 0.1),
                                                           np.eye(3), np.array([3, 4, -10])))))

    def test_local_background_is_removed_and_footprint_is_exact(self):
        edges = np.arange(-410., 411., 20)
        centers = (edges[:-1] + edges[1:]) / 2
        mu = np.full_like(centers, 0.4)
        signal = 0.002 + 2e-6 * centers
        signal[centers == 0] += 0.01
        result = equivalent_width_profiles(signal[None], edges[None], centers[None], mu[None])
        np.testing.assert_allclose(result[0], [0.2, 0.08])
        result = equivalent_width_profiles(signal[None, ::-1], edges[None, ::-1], centers[None, ::-1], mu[None])
        np.testing.assert_allclose(result[0], [0.2, 0.08])
        signal[centers == 0] = np.nan
        with self.assertRaisesRegex(ValueError, "cobrir"):
            equivalent_width_profiles(signal[None], edges[None], centers[None], mu[None])
