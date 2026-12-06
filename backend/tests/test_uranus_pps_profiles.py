"""Proves del flux de reducció PPS sense accés a la xarxa."""

import importlib.util
from pathlib import Path
import tempfile
import unittest


SPEC = importlib.util.spec_from_file_location(
    "uranus_pps_profiles", Path(__file__).resolve().parents[2] / "tools/uranus_pps_profiles.py"
)
PPS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(PPS)


class UranusPpsTests(unittest.TestCase):
    def test_partial_cells_and_signed_noise(self):
        result = PPS.summarize(
            "100,5,1,-1,-2,0\n101,5,1,2,1,3\n102,5,1,1,0,2", 1, 100, 102
        )
        self.assertEqual(result["uncensoredEquivalentDepthSubtotalKm"], 2)
        self.assertEqual(result["uncensoredDepthWeightedRadiusKm"], 101.5)

    def test_censoring_is_not_depth(self):
        result = PPS.summarize("100,5,1,99,3,99\n101,5,1,2,1,99", 1, 99.5, 101.5)
        self.assertEqual(result["censoredDepthCount"], 1)
        self.assertEqual(result["censoredUpperCount"], 2)
        self.assertEqual(result["uncensoredEquivalentDepthSubtotalKm"], 2)

    def test_missing_and_gapped_data_rejected(self):
        with self.assertRaisesRegex(ValueError, "sense mesura"):
            PPS.summarize("100,0,99,0,-9,99", 1, 99.5, 100.5)
        with self.assertRaisesRegex(ValueError, "llacuna"):
            PPS.summarize("100,5,1,2,1,3\n102,5,1,2,1,3", 1, 99.5, 102.5)
        with self.assertRaisesRegex(ValueError, "coberta"):
            PPS.summarize("100,5,1,2,1,3", 1, 99.5, 101.5)

    def test_checksum_guard(self):
        with tempfile.TemporaryDirectory() as working:
            table = Path(working) / "product.TAB"
            table.write_bytes(b"canviat")
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                PPS.verified(table, "0" * 64)


if __name__ == "__main__":
    unittest.main()
