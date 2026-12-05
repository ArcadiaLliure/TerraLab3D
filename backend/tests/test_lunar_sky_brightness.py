import math
from types import SimpleNamespace

import pytest

from terralab3d.domain.sky_background.lunar_sky_brightness import (
    REFERENCE_SKY_NL,
    estimate_lunar_sky,
)
from terralab3d.domain.sky_background.sky_environment import SkyEnvironmentComposer
from terralab3d.domain.sky_background.solar_direction import sun_direction_enu


def magnitude(phase):
    return -12.73 + 0.026 * phase + 4e-9 * phase**4


def direction(altitude, azimuth=0.0):
    return sun_direction_enu(altitude, azimuth)


def azimuth_at_separation(lunar_alt, sky_alt, separation):
    h_moon, h_sky, rho = map(math.radians, (lunar_alt, sky_alt, separation))
    return math.degrees(math.acos(
        (math.cos(rho) - math.sin(h_moon) * math.sin(h_sky)) /
        (math.cos(h_moon) * math.cos(h_sky))
    ))


@pytest.mark.parametrize("phase,altitude,expected", [(0, 60, 28.75), (90, 60, 2.62), (120, 60, 0.76), (0, 8, 16.59)])
def test_independent_examples(phase, altitude, expected):
    lunar = estimate_lunar_sky(direction(altitude), magnitude(phase), 0.20, 1)
    assert lunar is not None
    azimuth = azimuth_at_separation(altitude, 45, 45)
    assert lunar.brightness_nl(direction(45, azimuth)) / REFERENCE_SKY_NL == pytest.approx(expected, abs=0.018)


def test_limb_horizon_and_eclipse():
    full = estimate_lunar_sky(direction(45), magnitude(0), .25, 1)
    eclipse = estimate_lunar_sky(direction(45), magnitude(0), .25, .2)
    assert eclipse and full
    same_direction = direction(45)
    assert math.isfinite(full.brightness_nl(same_direction))
    assert full.brightness_nl(same_direction) > full.brightness_nl(direction(45, 60)) > 0
    assert eclipse.brightness_nl(same_direction) == pytest.approx(full.brightness_nl(same_direction) * .2)
    assert full.brightness_nl(direction(-5)) == 0
    assert estimate_lunar_sky(direction(0), magnitude(0), .25, 1) is None
    assert estimate_lunar_sky(direction(50), float("nan"), .25, 1) is None
    assert estimate_lunar_sky(direction(50), None, .25, 1) is None
    assert estimate_lunar_sky(direction(50), magnitude(0), 0, 1) is None
    assert estimate_lunar_sky(direction(50), magnitude(0), .25, 0) is None
    low = estimate_lunar_sky(direction(.01), magnitude(0), .25, 1)
    above = estimate_lunar_sky(direction(2), magnitude(0), .25, 1)
    assert low and above and low.scale_nl < above.scale_nl * .001


def test_composer_preserves_moonless_metrics_and_does_not_use_ridge_as_switch():
    composer = SkyEnvironmentComposer()
    sun = SimpleNamespace(direction_enu=direction(-35), horizontal=SimpleNamespace(altitude_deg=-35, azimuth_deg=0))
    moon = SimpleNamespace(direction_enu=direction(8), apparent_magnitude=magnitude(0), horizon_visible=False)
    base = composer.compose(sun, 1)
    active = composer.compose(sun, 2, moon=moon)
    assert base.to_dict()["lunarSky"] is None
    assert active.to_dict()["lunarSky"]["zenithNanoLamberts"] > 0
    assert active.visibility == base.visibility
    assert (active.bortle_class, active.sqm_zenith) == (base.bortle_class, base.sqm_zenith)
    composer.atmosphere_enabled = False
    assert composer.compose(sun, 3, moon=moon).lunar_sky is None
