"""Contracte amb l'etiqueta PDS i el format binari VICAR dels productes ISS."""
import unittest

import numpy as np

from uranus_voyager_iss import decode_geomed, keyword


class UranusVoyagerIssTests(unittest.TestCase):
    def setUp(self):
        self.product = {"image": "TEST_GEOMED.IMG", "instrument": "ISSW", "endUtc": "1986-01-24T21:33:33.00"}
        self.label = """PDS_VERSION_ID = PDS3
RECORD_TYPE = FIXED_LENGTH
RECORD_BYTES = 256
FILE_RECORDS = 3
^IMAGE = ("TEST_GEOMED.IMG", 2)
DATA_SET_ID = "VG2-U-ISS-2/3/4/6-PROCESSED-V1.0"
PRODUCT_TYPE = GEOMETRICALLY_CORRECTED_IMAGE
INSTRUMENT_HOST_NAME = "VOYAGER 2"
INSTRUMENT_ID = "ISSW"
PRODUCT_ID = "TEST_GEOMED.IMG"
FILTER_NAME = "CLEAR"
IMAGE_TIME = 1986-01-24T21:33:33.00
SAMPLE_TYPE = LSB_INTEGER
SAMPLE_BITS = 16
LINES = 2
LINE_SAMPLES = 128
REFLECTANCE_SCALING_FACTOR = 1E-06
EXPOSURE_DURATION = 96 <SECOND>
HORIZONTAL_PIXEL_FOV = 0.003364 <DEGREE>
VERTICAL_PIXEL_FOV = 0.003364 <DEGREE>
"""
        header = "LBLSIZE=256 FORMAT='HALF' RECSIZE=256 ORG='BSQ' NL=2 NS=128 NB=1 NBB=0 NLB=0 INTFMT='LOW' EOL=0"
        self.payload = header.encode("ascii").ljust(256) + np.arange(-127, 129, dtype="<i2").tobytes()

    def test_signed_little_endian_and_scale_not_exposure(self):
        metadata, reflectance = decode_geomed(self.label, self.payload, self.product)
        self.assertAlmostEqual(reflectance[0, 0], -127e-6)
        self.assertAlmostEqual(reflectance[-1, -1], 128e-6)
        self.assertEqual(metadata["negativeSamples"], 127)
        self.assertEqual(metadata["zeroSamples"], 1)
        self.assertEqual(metadata["exposureSeconds"], 96)

    def test_reject_short_payload_and_header_conflict(self):
        with self.assertRaisesRegex(ValueError, "Disposició"):
            decode_geomed(self.label, self.payload[:-1], self.product)
        with self.assertRaisesRegex(ValueError, "VICAR"):
            decode_geomed(self.label, self.payload.replace(b"INTFMT='LOW'", b"INTFMT='BIG'", 1), self.product)

    def test_missing_value_cannot_consume_the_following_line(self):
        with self.assertRaises(ValueError):
            keyword("VALUE =\nSECOND = 2\n", "VALUE")
