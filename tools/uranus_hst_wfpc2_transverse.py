"""Diagnòstic del fons residual en zones sense anells, amb flancs angulars."""
from __future__ import annotations

import numpy as np
from scipy.optimize import least_squares


def terms(radial: np.ndarray, angle: np.ndarray) -> np.ndarray:
    return np.stack((np.ones_like(radial), radial, angle, radial**2, radial*angle, angle**2), axis=-1)


def transverse_residual(focal_xy, radial_offset_km, valid, normal_image):
    """Prediu només dins ±14°; ajusta la mateixa franja radial a 14°–28°.

    El cridador ha d'aïllar un radi de control lliure d'anells en tots dos
    flancs. Per construcció, un senyal restringit a l'ansa no entra a l'ajust.
    No és un estimador aplicable directament a una banda real que envolta Urà.
    """
    radial = radial_offset_km / 2700.0
    finite = valid & np.isfinite(normal_image) & np.isfinite(radial)
    supported = finite & (abs(radial) <= 1)
    result = normal_image.copy()
    stats = {}
    for key, sign in (("plus", 1), ("minus", -1)):
        angle = np.rad2deg(np.arctan2(focal_xy[..., 1], sign*focal_xy[..., 0])) / 14
        train = supported & (abs(angle) >= 1) & (abs(angle) <= 2)
        target = supported & (abs(angle) < 1)
        if not np.any(target):
            raise ValueError(f"{key}: ansa sense cobertura")
        # No extrapolar un fons des d'un sol flanc o d'una única vora radial.
        for radial_sign in (-1, 1):
            for angular_sign in (-1, 1):
                quadrant = train & (radial_sign*radial > 0) & (angular_sign*angle > 0)
                if np.count_nonzero(quadrant) < 8:
                    raise ValueError(f"{key}: manca suport angular i radial del fons")
        supported_radius = radial[train]
        if np.any((radial[target] < supported_radius.min()) | (radial[target] > supported_radius.max())):
            # Els píxels de la vora exacta poden caure només al sector central.
            # Només cal cobrir els centres de les franges usades per l'extractor.
            if supported_radius.min() > -.9 or supported_radius.max() < .9:
                raise ValueError(f"{key}: el fons extrapolaria la franja radial")
        design = terms(radial[train], angle[train])
        if np.linalg.cond(design) > 100:
            raise ValueError(f"{key}: base de fons mal condicionada")
        values = normal_image[train]
        initial = np.linalg.lstsq(design, values, rcond=None)[0]
        residue = values - design @ initial
        scale = np.maximum(1e-12, 1.4826*np.median(np.abs(residue-np.median(residue))))
        fit = least_squares(
            lambda p: (design @ p - values) / scale,
            initial, loss="soft_l1",
            jac=lambda _p: design / scale,
        )
        if not fit.success:
            raise ValueError(f"{key}: el fons no convergeix")
        result[target] -= terms(radial[target], angle[target]) @ fit.x
        stats[key] = {"trainingPixels": int(np.count_nonzero(train)), "madNormalIOverF": float(scale)}
    return result, stats
