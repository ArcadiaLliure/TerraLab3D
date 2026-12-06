"""Verifica que el mateix suport compara patrons coneguts en tots dos marcs."""
import unittest

from astropy.wcs import WCS
import numpy as np
from scipy.ndimage import map_coordinates
from scipy.ndimage import gaussian_filter

from uranus_hst_wfpc2_registration import ControlFrame, compare


class RegistrationTests(unittest.TestCase):
    def frame(self, values, cx, cy, extra_mask=None):
        wcs = WCS(naxis=2)
        wcs.wcs.crval = [23.,31.]
        wcs.wcs.crpix = [cx+1, cy+1]
        wcs.wcs.cdelt = [-.000012, .000012]
        wcs.wcs.ctype = ["RA---TAN","DEC--TAN"]
        y,x = np.indices(values.shape)
        r = np.hypot(x-cx,y-cy)
        mask = (r < 90) & (r > 36)
        if extra_mask is not None:
            mask &= extra_mask
        return ControlFrame(values,mask,cx,cy,wcs,wcs.pixel_to_world(cx,cy))

    def test_prefers_detector_for_fixed_pattern(self):
        image = gaussian_filter(np.random.default_rng(42).standard_normal((300,300)),2)
        a,b = (self.frame(image,x,150) for x in (145,157))
        score = compare(a,b,a.prepare(),b.prepare())
        self.assertGreater(score["commonBlocks"],300)
        self.assertGreater(score["rhoDetector"],.95)
        self.assertLess(abs(score["rhoSky"]),.2)

    def test_prefers_sky_for_shifted_pattern(self):
        image = gaussian_filter(np.random.default_rng(43).standard_normal((300,300)),2)
        a = self.frame(image,145,150)
        b = self.frame(np.roll(image,12,axis=1),157,150)
        score = compare(a,b,a.prepare(),b.prepare())
        self.assertGreater(score["rhoSky"],.95)
        self.assertLess(abs(score["rhoDetector"]),.2)

    def test_sky_registration_accounts_for_detector_rotation(self):
        image = gaussian_filter(np.random.default_rng(44).standard_normal((300,300)),2)
        a = self.frame(image,145,150)
        b = self.frame(np.zeros_like(image),157,150)
        b.wcs.wcs.pc = [[0,-1],[1,0]]
        y,x = np.indices(image.shape,dtype=float)
        # +x al segon detector correspon a +y al primer WCS TAN.
        # Amb la matriu PC (gir antihorari), +y correspon a -x.
        reference_x = 145-(y-150)
        reference_y = 150+(x-157)
        b.residual_dn = map_coordinates(image,[reference_y,reference_x],order=1)
        self.assertGreater(compare(a,b,a.prepare(),b.prepare())["rhoSky"],.95)

    def test_rejects_small_displacement_and_disjoint_support(self):
        image = np.zeros((300,300))
        a,b = (self.frame(image,x,150) for x in (145,147))
        self.assertIn("rejected",compare(a,b,a.prepare(),b.prepare()))
        x = np.indices(image.shape)[1]
        c = self.frame(image,170,150,x>190)
        d = self.frame(image,145,150,x<120)
        self.assertIn("rejected",compare(c,d,c.prepare(),d.prepare()))
