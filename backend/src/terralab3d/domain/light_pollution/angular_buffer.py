"""Buffer angular de skyglow amb serialització binària per al bridge.

El buffer conté la radiància relativa de la contaminació lumínica artificial
sobre una graella regular (azimut × elevació). La serialització és un array
``float32`` continu amb metadades JSON separades, seguint el patró del perfil
d'horitzó existent.
"""

from __future__ import annotations

import json
import struct
from typing import Any

import numpy as np
from numpy.typing import NDArray

from terralab3d.domain.light_pollution.skyglow_models import (
    DirectionalSkyglowSnapshot,
    SkyglowGridSpec,
)


def pack_skyglow_snapshot(
    snapshot: DirectionalSkyglowSnapshot,
) -> tuple[dict[str, Any], bytes]:
    """Serialitza el snapshot de skyglow per a publicació binària.

    Retorna una tupla (metadades_json, payload_binari) seguint el patró
    de ``pack_horizon_profile``.

    Layout binari:
        [radiance_buffer float32] [terrain_mask uint8]
    """
    radiance = np.ascontiguousarray(snapshot.radiance_buffer, dtype="<f4")
    terrain = np.ascontiguousarray(snapshot.terrain_mask, dtype=np.uint8)

    radiance_bytes = radiance.tobytes()
    terrain_bytes = terrain.tobytes()
    payload = radiance_bytes + terrain_bytes

    grid = snapshot.grid
    metadata: dict[str, Any] = {
        "role": "skyglow_snapshot",
        "resourceId": "earth.skyglow.angular",
        "version": snapshot.generation,
        "solverVersion": snapshot.solver_version,
        "atmosphereVersion": snapshot.atmosphere_version,
        "emissionSourceSha256": snapshot.emission_source_sha256,
        "emissionModelVersion": snapshot.emission_model_version,
        "observer": {
            "latitudeDeg": snapshot.observer.latitude_deg,
            "longitudeDeg": snapshot.observer.longitude_deg,
            "zAbsM": snapshot.observer.z_abs_m,
            "verticalDatum": snapshot.observer.vertical_datum.value,
        },
        "grid": {
            "nAzimuth": grid.n_azimuth,
            "nElevation": grid.n_elevation,
            "azimuthStartDeg": grid.azimuth_start_deg,
            "azimuthStepDeg": grid.azimuth_step_deg,
            "elevationStartDeg": grid.elevation_start_deg,
            "elevationStepDeg": grid.elevation_step_deg,
            "azimuthConvention": grid.azimuth_convention,
            "angleConvention": grid.angle_convention,
        },
        "bufferLayout": {
            "radianceBuffer": {
                "offset": 0,
                "length": len(radiance_bytes),
                "dtype": "float32",
                "shape": [grid.n_elevation, grid.n_azimuth],
            },
            "terrainMask": {
                "offset": len(radiance_bytes),
                "length": len(terrain_bytes),
                "dtype": "uint8",
                "shape": [grid.n_elevation, grid.n_azimuth],
            },
        },
        "byteLength": len(payload),
        "coverage": snapshot.coverage,
        "sourceRadiusM": snapshot.source_radius_m,
        "sourceCount": snapshot.source_count,
        "totalEmissionProxy": snapshot.total_emission_proxy,
        "peakRadiance": snapshot.peak_radiance,
        "unit": snapshot.unit,
        "angularStatus": snapshot.angular_status,
        "errorEstimate": snapshot.error_estimate,
    }
    return metadata, payload


def unpack_skyglow_buffer(
    metadata: dict[str, Any],
    payload: bytes,
) -> tuple[NDArray[np.float32], NDArray[np.uint8], SkyglowGridSpec]:
    """Desserialitza el payload binari de skyglow.

    Retorna (radiance_buffer, terrain_mask, grid_spec).
    Útil per a proves i validació.
    """
    grid_info = metadata["grid"]
    grid = SkyglowGridSpec(
        n_azimuth=grid_info["nAzimuth"],
        n_elevation=grid_info["nElevation"],
        azimuth_start_deg=grid_info["azimuthStartDeg"],
        azimuth_step_deg=grid_info["azimuthStepDeg"],
        elevation_start_deg=grid_info["elevationStartDeg"],
        elevation_step_deg=grid_info["elevationStepDeg"],
        azimuth_convention=grid_info.get("azimuthConvention", "north_zero_clockwise"),
        angle_convention=grid_info.get("angleConvention", "altitude_deg"),
    )

    layout = metadata["bufferLayout"]
    rad_info = layout["radianceBuffer"]
    mask_info = layout["terrainMask"]

    shape = (grid.n_elevation, grid.n_azimuth)

    radiance = np.frombuffer(
        payload, dtype="<f4",
        offset=rad_info["offset"],
        count=grid.n_azimuth * grid.n_elevation,
    ).reshape(shape).copy()

    terrain_mask = np.frombuffer(
        payload, dtype=np.uint8,
        offset=mask_info["offset"],
        count=grid.n_azimuth * grid.n_elevation,
    ).reshape(shape).copy()

    return radiance, terrain_mask, grid
