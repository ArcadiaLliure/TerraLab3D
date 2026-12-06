"""Contractes de les fonts de cobertura ACS/HRC."""
import unittest

from astropy.io.fits import Header

from uranus_hst_acs_archive import fits_header, group_exposure_windows, parse_ephemeris


class HstArchiveTests(unittest.TestCase):
    def test_reads_only_padded_header_blocks(self):
        primary = Header({"SIMPLE":True,"NAXIS":0})
        second = Header({"XTENSION":"IMAGE","EXTNAME":"SCI","EXTVER":1})
        buf = primary.tostring().encode()+second.tostring().encode()+b"\xff"*30
        first, offset = fits_header(buf,0)
        self.assertEqual(offset,2880)
        self.assertEqual(first["NAXIS"],0)
        self.assertEqual(fits_header(buf,offset)[0]["EXTNAME"],"SCI")
        with self.assertRaises(ValueError):
            fits_header(buf[:80],0)

    def test_columns_resolved_by_label_instead_of_position(self):
        text = (" Date__(UT), , R.A._(ICRF), DEC_(ICRF), ObsSub-LAT, NP.ang, S-T-O, delta, r\n"
                "$$SOE\n 2003-Aug-25 19:22:05.001, ,333,-11,-17,257,.0755,19,20\n$$EOE\n")
        row = parse_ephemeris(text)["2003-08-25T19:22:05.001"]
        self.assertEqual(row,{"ra":333.,"dec":-11.,"latitude":-17.,"polePa":257.,
                              "observerAu":19.,"solarAu":20.,"phase":.0755})

    def test_visit_can_contain_more_than_one_orbit(self):
        rows = [{"utc":"2003-08-25T"+t} for t in ("10:54:00","10:00:00","10:06:00","11:51:00","11:57:00")]
        self.assertEqual([len(x) for x in group_exposure_windows(rows)],[2,1,2])
