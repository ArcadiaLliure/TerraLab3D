"""Perfils de radiància aparent a les anses d’Urà, abans de separar-ne la PSF."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
from pathlib import Path

from astropy.coordinates import SkyCoord
from astropy.io import fits
from astropy.wcs import WCS
import numpy as np
from scipy.ndimage import map_coordinates
from scipy.optimize import least_squares

from uranus_hst_calibration import MANIFEST, load_calibrated_product


AU_KM = 149597870.700


@dataclass(frozen=True)
class Projection:
    distance_km: float
    observer_opening_deg: float
    pole_pa_deg: float

    def ring_plane(self, east: np.ndarray, north: np.ndarray):
        """Intersecció exacta del raig gnomònic amb el pla, en km."""
        sine = np.sin(np.deg2rad(self.observer_opening_deg))
        if not np.isfinite(self.distance_km) or self.distance_km <= 0 or abs(sine) < 1e-4:
            raise ValueError("Pla d'anells no resoluble amb aquesta geometria")
        pa = np.deg2rad(self.pole_pa_deg)
        major = np.cos(pa) * east - np.sin(pa) * north
        minor = np.sin(pa) * east + np.cos(pa) * north
        # Eix òptic cap al planeta. La component del pol cap a l'observador és sin B.
        denominator = 1 - minor * np.cos(np.deg2rad(self.observer_opening_deg)) / sine
        with np.errstate(divide="ignore", invalid="ignore"):
            factor = np.where(denominator > 0, self.distance_km / denominator, np.nan)
        return factor * major, factor * minor / sine


def unit_vectors(ra_deg, dec_deg):
    ra, dec = np.deg2rad(ra_deg), np.deg2rad(dec_deg)
    return np.stack((np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)), axis=-1)


def detector_solid_angles(wcs: WCS, shape: tuple[int, int]) -> np.ndarray:
    """Àrea sòlida de cada quadrilàter SIP, sense remostrejar ni variar la PSF."""
    y, x = np.indices((shape[0] + 1, shape[1] + 1), dtype=float)
    corners = unit_vectors(*wcs.pixel_to_world_values(x - 0.5, y - 0.5))
    a, b, c, d = corners[:-1, :-1], corners[:-1, 1:], corners[1:, 1:], corners[1:, :-1]

    def triangle(p, q, r):
        determinant = np.einsum("...i,...i->...", p, np.cross(q - p, r - p))
        denom = 4 - 0.5 * sum(np.sum((i - j) ** 2, axis=-1) for i, j in ((p, q), (q, r), (r, p)))
        return 2 * np.arctan2(np.abs(determinant), denom)

    return triangle(a, b, c) + triangle(a, c, d)


def tangent_axes(wcs: WCS, shape: tuple[int, int], center: SkyCoord):
    y, x = np.indices(shape, dtype=float)
    ray = unit_vectors(*wcs.pixel_to_world_values(x, y))
    ra, dec = center.ra.rad, center.dec.rad
    axis = unit_vectors(center.ra.deg, center.dec.deg)
    east = np.array([-np.sin(ra), np.cos(ra), 0])
    north = np.array([-np.sin(dec) * np.cos(ra), -np.sin(dec) * np.sin(ra), np.cos(dec)])
    forward = ray @ axis
    return (ray @ east) / forward, (ray @ north) / forward


def fit_limb(science: np.ndarray, wcs: WCS, geometry: Projection, axes_km: tuple[float, float]):
    """Centra amb el limbe, no amb la fotometria dels anells ni el WCS del target."""
    # El nucli saturat només fa de llavor geomètrica; no se'n treu flux ni se'n
    # converteixen els pixels saturats en mesures. El blooming queda fora del fit robust.
    threshold = 0.5 * np.nanpercentile(science, 99.9)
    row, col = np.where(science > threshold)
    if row.size < 100:
        raise ValueError("Disc massa poc mostrejat per ajustar-ne el limbe")
    seed = wcs.pixel_to_world(float(np.median(col)), float(np.median(row)))
    frame = seed.skyoffset_frame()
    angles = np.linspace(0, 2 * np.pi, 240, endpoint=False)
    east, north = np.cos(angles), np.sin(angles)
    pa = np.deg2rad(geometry.pole_pa_deg)
    major, minor = np.cos(pa) * east - np.sin(pa) * north, np.sin(pa) * east + np.cos(pa) * north
    eq, pol = axes_km
    sin_b = np.sin(np.deg2rad(geometry.observer_opening_deg))
    short_axis = np.hypot(eq * sin_b, pol * np.sqrt(1 - sin_b**2))
    rad_to_arcsec = 180 * 3600 / np.pi
    ellipse = rad_to_arcsec / geometry.distance_km / np.hypot(major / eq, minor / short_axis)
    offsets = np.linspace(-0.75, 1.75, 251)
    trial = ellipse[:, None] + offsets
    sky = SkyCoord(lon=east[:, None] * trial / 3600, lat=north[:, None] * trial / 3600,
                   unit="deg", frame=frame).icrs
    x, y = wcs.world_to_pixel(sky)
    values = map_coordinates(science, [y, x], order=1, mode="constant", cval=np.nan)
    signed_gradient = -(values[:, 2:] - values[:, :-2])
    ranked = np.where(np.isfinite(signed_gradient), signed_gradient, -np.inf)
    peak = np.argmax(ranked, axis=1)
    good = (ranked[np.arange(len(peak)), peak] > threshold / 8) & (peak > 0) & (peak < len(offsets) - 3)
    if np.count_nonzero(good) < 80:
        raise ValueError("No s'han pogut identificar prou sectors del limbe")
    matrix = np.stack((east, north, np.ones_like(east)), axis=1)[good]
    observed = offsets[peak[good] + 1]
    result = least_squares(lambda p: matrix @ p - observed, np.zeros(3), loss="soft_l1", f_scale=0.05)
    if not result.success or np.linalg.norm(result.x[:2]) > 0.65:
        raise ValueError("El centre ajustat no és compatible amb la cerca del limbe")
    residual = float(np.median(np.abs(result.fun)))
    if residual > 0.40:
        raise ValueError("L'ajust del limbe no té prou coherència angular")
    center = SkyCoord(lon=result.x[0] / 3600, lat=result.x[1] / 3600, unit="deg", frame=frame).icrs
    return center, {
        "centerICRSDeg": [center.ra.deg, center.dec.deg],
        "centerDetectorXY": [float(x) for x in wcs.world_to_pixel(center)],
        "limbMedianAbsoluteResidualArcsec": residual, "limbScaleOffsetArcsec": float(result.x[2]),
        "limbSectors": int(np.count_nonzero(good)),
        "registrationValidated": False,
    }


def ansa_profile(major, minor, solid_angle, radiance, error, edges, half_sector_deg=20):
    """Mitjanes per àrea sòlida: cada costat es conserva separat."""
    radius = np.hypot(major, minor)
    selected = (np.abs(minor) <= np.tan(np.deg2rad(half_sector_deg)) * np.abs(major)
                ) & (solid_angle > 0) & np.isfinite(solid_angle) & np.isfinite(radius)
    n = len(edges) - 1
    profiles = {}
    for side, sign in (("plus", 1), ("minus", -1)):
        in_bin = selected & (sign * major > 0) & (radius >= edges[0]) & (radius < edges[-1])
        bins = np.searchsorted(edges, radius[in_bin], side="right") - 1
        weights = solid_angle[in_bin]
        value, sigma = radiance[in_bin], error[in_bin]
        good = np.isfinite(value) & np.isfinite(sigma) & (sigma > 0)

        def totals(values):
            return np.bincount(bins[good], weights=values, minlength=n)

        coverage = totals(weights[good])
        count = np.bincount(bins[good], minlength=n)
        sampled = np.bincount(bins, weights=weights, minlength=n)
        sums = totals(weights[good] * value[good])
        variance = totals((weights[good] * sigma[good])**2)
        profiles[side] = [{
            "radiusKm": [float(edges[i]), float(edges[i + 1])], "nPixels": int(count[i]),
            "validSolidAngleFractionOfDetectorSamples": float(coverage[i] / sampled[i]) if sampled[i] else None,
            "mean": float(sums[i] / coverage[i]) if coverage[i] else None,
            "detectorSigmaOnly": float(np.sqrt(variance[i]) / coverage[i]) if coverage[i] else None,
        } for i in range(n)]
    return profiles


def reduce_ansae(directory: Path, product: dict, manifest: dict):
    calibration, flux, error = load_calibrated_product(directory, product, manifest)
    reference = product["geocentricProjectionCheck"]
    projection = Projection(reference["observerDistanceAu"] * AU_KM, reference["observerOpeningDeg"],
                            reference["polePositionAngleDeg"])
    with fits.open(directory / product["file"]) as f:
        science = f["SCI", 1]
        wcs = WCS(science.header, f)
        if wcs.sip is None:
            raise ValueError("Falta la distorsió SIP calibrada")
        center, limb = fit_limb(science.data, wcs, projection, (25559.0, 24973.0))
        major, minor = projection.ring_plane(*tangent_axes(wcs, flux.shape, center))
        angle = detector_solid_angles(wcs, flux.shape)
        # FLT corregit pel flat: el flux per a fotometria integrada requeriria
        # PAM = Ω/Ω_ref. Per obtenir radiància es divideix per Ω; queda Ω_ref.
        # STScI ACS DHB 5.1 i convenció de referència al CRPIX d'aquest producte.
        x0, y0 = wcs.wcs.crpix - 1
        reference_area = float(angle[int(y0), int(x0)])
        if not np.isfinite(reference_area) or reference_area <= 0:
            raise ValueError("Àrea sòlida de referència invàlida")
    return {
        "calibration": calibration, "limb": limb, "projection": reference,
        "referenceSolidAngleSr": reference_area, "halfAnsaSectorDeg": 20,
        "unit": "erg s^-1 cm^-2 Angstrom^-1 sr^-1; PHOTFLAM CLEAR equivalent",
        "containsPlanetScatteredLight": True, "isReflectanceIF": False,
        "profiles": ansa_profile(major, minor, angle, flux / reference_area, error / reference_area,
                                 np.arange(36000.0, 112001.0, 400)),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir", type=Path)
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    print(json.dumps([reduce_ansae(args.archive_dir, p, manifest) for p in manifest["products"]],
                     indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
