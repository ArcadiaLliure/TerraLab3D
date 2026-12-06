"""Geometria per píxel de les imatges Voyager ISS en marcs PDS4 d’anells."""
from __future__ import annotations

import argparse
from hashlib import file_digest
import json
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares
import spiceypy as spice

from uranus_pps_profiles import verified
from uranus_ring_orbit_reference import MANIFEST as ORBITS, read_fit
from uranus_voyager_iss import MANIFEST, read_product


KERNELS = MANIFEST.with_name("voyager-spice-sources.json")


def project_ring_pixel(columns, rows, shape, rad_per_pixel, camera_to_ring, center_ring_km):
    """Camp gnomònic GEOMED: creua cada raig amb z=0 del marc focal de l'anell."""
    rows = (rows - (shape[0] - 1) / 2) * rad_per_pixel[1]
    columns = (columns - (shape[1] - 1) / 2) * rad_per_pixel[0]
    rays = np.stack((columns, rows, np.ones_like(columns)), axis=-1) @ camera_to_ring.T
    z = rays[..., 2]
    with np.errstate(divide="ignore", invalid="ignore"):
        distance = np.where(np.abs(z) > 1e-12, center_ring_km[2] / z, np.nan)
    distance = np.where(distance > 0, distance, np.nan)
    return distance[..., None] * rays - center_ring_km


def orbital_axis_at_point(point, e):
    """Semieix equivalent al radi mesurat a l'anomalia d'aquest píxel."""
    return (np.hypot(point[..., 0], point[..., 1]) + e * point[..., 0]) / (1 - e * e)


def calibrate_pointing(reference_image, axis_at_pixel, semi_major_km):
    """Ajust només l'arc ε de la imatge estreta d'aproximació.

    Mostreja files intercalades separades entre ajust i comprovació interna.
    No confon aquests píxels amb una observació independent ni fa servir ζ.
    """
    height, width = reference_image.shape
    rows = np.arange(height // 8, 7 * height // 8, 4)
    strip = reference_image[rows, width // 8:7 * width // 8]
    axis = axis_at_pixel(np.broadcast_to(np.arange(width // 8, 7 * width // 8), strip.shape),
                         np.broadcast_to(rows[:, None], strip.shape))
    signal = np.where(np.abs(axis - semi_major_km) < 1500, strip, -np.inf)
    cols = np.argmax(signal, axis=1)
    peaks = signal[np.arange(rows.size), cols]
    good = np.isfinite(peaks) & (peaks > np.quantile(strip, 0.99))
    rows, cols = rows[good].astype(float), (cols[good] + width // 8).astype(float)
    if len(rows) < 30:
        raise ValueError("L'ε no es resol prou per ajustar el punt de mira")

    def residual(parameters, use):
        dx, dy = parameters
        return axis_at_pixel(cols[use] + dx, rows[use] + dy) - semi_major_km

    train = np.arange(len(rows)) % 2 == 0
    correction = least_squares(residual, [0, 0], args=(train,), loss="soft_l1",
                               f_scale=40, bounds=([-150, -150], [150, 150]))
    before = np.abs(residual([0, 0], ~train))
    after = np.abs(residual(correction.x, ~train))
    if not correction.success or np.max(np.abs(correction.x)) >= 149.99 or np.median(after) >= 0.5 * np.median(before):
        raise ValueError("L'ajust no redueix l'error de l'ε a les files reservades")
    return {"offsetPixelsXY": correction.x.tolist(), "trainRows": int(np.count_nonzero(train)),
            "checkRowsSameExposure": int(np.count_nonzero(~train)),
            "medianAbsoluteResidualBeforeKm": float(np.median(before)),
            "medianAbsoluteResidualAfterKm": float(np.median(after)),
            "p90AbsoluteResidualAfterKm": float(np.quantile(after, 0.9))}


def equivalent_width_profiles(image, radial_edges_km, observed_center_km, normal_mu):
    """I/F i μ×I/F integrats amb el pedestal local de dos costats.

    Les vores són en radi des del centre de l'ε (en km); les files sense
    cobertura o amb radi no monòton no produeixen cap estimació.
    """
    values = []
    for per_row, edges, offsets, mu in zip(image, radial_edges_km, observed_center_km, normal_mu):
        differences = np.diff(edges)
        if not (np.all(differences > 0) or np.all(differences < 0)):
            continue
        finite = np.isfinite(per_row) & np.isfinite(offsets) & np.isfinite(mu)
        wings = [finite & (offsets > low) & (offsets < high) for low, high in ((-400, -250), (250, 400))]
        if any(np.count_nonzero(w) < 3 for w in wings):
            continue
        x1, x2 = [np.median(offsets[w]) for w in wings]
        y1, y2 = [np.median(per_row[w]) for w in wings]
        background = y1 + (y2 - y1) / (x2 - x1) * (offsets - x1)
        lows = np.minimum(edges[:-1], edges[1:])
        highs = np.maximum(edges[:-1], edges[1:])
        widths = np.maximum(0, np.minimum(highs, 200) - np.maximum(lows, -200))
        region = finite & np.isfinite(widths) & (widths > 0)
        if abs(np.sum(widths[region]) - 400) > 1e-6:
            continue
        signal = (per_row[region] - background[region]) * widths[region]
        values.append([np.sum(signal), np.sum(signal * mu[region])])
    if not values:
        raise ValueError("No s'han pogut mesurar els fons locals i cobrir la banda ε")
    return np.array(values)


def load_verified_kernels(directory):
    sources = json.loads(KERNELS.read_text(encoding="utf-8"))
    orbit = json.loads(ORBITS.read_text(encoding="utf-8"))
    paths = []
    for resource in sources["kernels"]:
        path = directory / resource["file"]
        with path.open("rb") as stream:
            checksum = file_digest(stream, "sha256").hexdigest()
        if checksum != resource["sha256"]:
            raise ValueError(f"{path.name}: SHA-256 no coincideix")
        paths.append(str(path))
    for role, resource in orbit["files"].items():
        path = directory / resource["file"]
        checked = verified(path, resource["sha256"])
        if role == "fit":
            orbits = read_fit(checked.decode("utf-8"))
        else:
            paths.append(str(path))
    spice.furnsh(paths)
    return orbits


def camera_geometry(product):
    mid = spice.str2et(product["centralProjectionCheck"]["utcMidExposure"])
    stop = spice.str2et(product["endUtc"])
    # CK SEDR tipus 1: punts discrets, no una actitud contínua. Se selecciona
    # la presa al voltant del final (marge de 8 s per al rellotge SCLK actual).
    tick = spice.sce2c(-32, stop)
    tolerance = spice.sce2c(-32, stop + 8) - tick
    world_to_platform, found_tick = spice.ckgp(-32100, tick, tolerance, "J2000")
    arm_offset = spice.sct2e(-32, found_tick) - stop
    camera = "VG2_ISSNA" if product["instrument"] == "ISSN" else "VG2_ISSWA"
    camera_to_world = world_to_platform.T @ spice.pxform(camera, "VG2_SCAN_PLATFORM", mid)
    center, lt = spice.spkpos("799", mid, "J2000", "LT+S", "-32")
    ring_frame_epoch = mid - lt
    equator = spice.pxform("J2000", "URANUS_EQUATORIAL", ring_frame_epoch)
    opening = -np.degrees(np.arcsin((equator @ center)[2] / np.linalg.norm(center)))
    return camera_to_world, center, ring_frame_epoch, {"ckDeltaFromExposureEndS": float(arm_offset),
        "planetocentricOpeningDegPdsPole": float(opening), "centerDistanceKm": float(np.linalg.norm(center))}


def analyse(directory: Path, spice_dir: Path):
    result = []
    try:
        ring = load_verified_kernels(spice_dir)["epsilon"]
        for product in json.loads(MANIFEST.read_text(encoding="utf-8"))["products"]:
            metadata, image = read_product(directory, product)
            c2w, center, epoch, diagnostics = camera_geometry(product)
            to_ring = spice.pxform("J2000", "URING_EPSILON", epoch)
            pixel_pitch = np.tan(np.deg2rad(metadata["pixelFovDeg"]))

            def semimajor_at(columns, rows):
                point = project_ring_pixel(columns, rows, image.shape, pixel_pitch,
                                           to_ring @ c2w, to_ring @ center)
                return orbital_axis_at_point(point, ring["eccentricity"])

            diagnostics["image"] = product["image"]
            if product["image"].startswith("C2679019"):
                diagnostics["epsilonPointingCheck"] = calibrate_pointing(image, semimajor_at, ring["semiMajorKm"])
                dx, dy = diagnostics["epsilonPointingCheck"]["offsetPixelsXY"]
                rows = np.arange(image.shape[0] // 4, image.shape[0] * 3 // 4, 8)
                columns = np.arange(image.shape[1] // 8, image.shape[1] * 7 // 8)
                # Retalla abans d'integrar i conserva els residus negatius.
                xp, yp = np.meshgrid(columns + dx, rows + dy)
                xe, ye = np.meshgrid(np.append(columns - 0.5, columns[-1] + 0.5) + dx, rows + dy)
                local = project_ring_pixel(xp, yp, image.shape, pixel_pitch, to_ring @ c2w, to_ring @ center)
                local_direction = local + to_ring @ center
                mu = np.abs(local_direction[..., 2]) / np.linalg.norm(local_direction, axis=-1)
                e = ring["eccentricity"]
                center_axis = orbital_axis_at_point(local, e)
                edge_point = project_ring_pixel(xe, ye, image.shape, pixel_pitch,
                                                 to_ring @ c2w, to_ring @ center)
                edge_axis = orbital_axis_at_point(edge_point, e)
                # La diferència en semieix es converteix al radi local, a la mateixa anomalia.
                radial_factor = np.hypot(local[..., 0], local[..., 1]) / center_axis
                edge_factor = np.hypot(edge_point[..., 0], edge_point[..., 1]) / edge_axis
                widths = equivalent_width_profiles(image[np.ix_(rows, columns)],
                    (edge_axis - ring["semiMajorKm"]) * edge_factor,
                    (center_axis - ring["semiMajorKm"]) * radial_factor, mu)
                diagnostics["epsilonLocalSignal"] = {
                    "nRowsSingleExposure": int(widths.shape[0]), "offsetWindowKm": [-200, 200],
                    "backgroundOffsetsKm": [[-400, -250], [250, 400]],
                    "medianEquivalentWidthKm": float(np.median(widths[:, 0])),
                    "medianNormalEquivalentWidthKm": float(np.median(widths[:, 1])),
                    "normalEquivalentWidthQuantiles10To90Km": np.quantile(widths[:, 1], [0.1, 0.9]).tolist(),
                }
            result.append(diagnostics)
        return result
    finally:
        spice.kclear()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_dir", type=Path)
    parser.add_argument("spice_dir", type=Path)
    args = parser.parse_args()
    print(json.dumps(analyse(args.archive_dir, args.spice_dir), indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
