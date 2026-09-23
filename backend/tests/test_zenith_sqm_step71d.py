import math
import numpy as np
import pytest

from terralab3d.domain.light_pollution.skyglow_models import (
    DirectionalSkyglowSnapshot,
    ObserverPhysicalPose,
    SkyglowGridSpec,
    DEFAULT_GRID,
)
from terralab3d.domain.light_pollution.zenith_estimator import (
    estimate_zenith_sqm,
    sqm_to_bortle,
)


def create_dummy_snapshot(zenith_radiance: float) -> DirectionalSkyglowSnapshot:
    """Crea un snapshot sintètic on l'elevació zenital té el valor especificat."""
    # Shape = (n_elevation, n_azimuth) per DEFAULT_GRID
    radiance = np.zeros((DEFAULT_GRID.n_elevation, DEFAULT_GRID.n_azimuth), dtype=np.float32)
    # Posem el valor zenital a la capa més alta
    radiance[-1, :] = zenith_radiance
    
    return DirectionalSkyglowSnapshot(
        observer=ObserverPhysicalPose(41.0, 2.0, 100.0),
        atmosphere_version="test",
        emission_source_sha256="test",
        emission_model_version="1",
        grid=DEFAULT_GRID,
        radiance_buffer=radiance,
        terrain_mask=np.zeros_like(radiance, dtype=np.uint8),
        coverage=1.0,
        solver_version="1",
        source_radius_m=1000.0,
        source_count=1,
        total_emission_proxy=10.0,
        peak_radiance=zenith_radiance,
        generation=1,
    )


def test_bortle_scale() -> None:
    """Prova la conversió SQM -> Bortle."""
    assert sqm_to_bortle(22.0) == 1
    assert sqm_to_bortle(21.90) == 2
    assert sqm_to_bortle(21.70) == 3
    assert sqm_to_bortle(20.50) == 4
    assert sqm_to_bortle(19.60) == 5
    assert sqm_to_bortle(19.00) == 6
    assert sqm_to_bortle(18.50) == 7
    assert sqm_to_bortle(18.00) == 8
    assert sqm_to_bortle(17.00) == 9


def test_estimate_zero_artificial() -> None:
    """Si no hi ha llum artificial, SQM = 21.6 i Bortle 4 (segons l'escala de sqm_to_bortle)."""
    snap = create_dummy_snapshot(0.0)
    est = estimate_zenith_sqm(snap)
    
    assert math.isclose(est.sqm_zenith_mag_arcsec2, 21.6, abs_tol=1e-3)
    assert est.bortle_equivalent == 4
    assert est.total_zenith_radiance_mcd_m2 == est.natural_background_mcd_m2


def test_estimate_with_artificial() -> None:
    """Suma logarítmica de magnituds quan hi ha fons artificial."""
    snap = create_dummy_snapshot(0.174) # Igual al fons natural
    est = estimate_zenith_sqm(snap, calibration_factor=1.0)
    
    assert math.isclose(est.total_zenith_radiance_mcd_m2, 0.174 * 2, abs_tol=1e-5)
    assert math.isclose(est.sqm_zenith_mag_arcsec2, 21.6 - 0.75257, abs_tol=1e-3)
    assert est.bortle_equivalent == 4


def test_estimate_uncalibrated_flag() -> None:
    """Garanteix que el flag uncalibrated passa bé."""
    snap = create_dummy_snapshot(1.0)
    est = estimate_zenith_sqm(snap, uncalibrated=True)
    assert est.uncalibrated is True
    
    est2 = estimate_zenith_sqm(snap, uncalibrated=False)
    assert est2.uncalibrated is False
