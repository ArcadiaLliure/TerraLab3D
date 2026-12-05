import math
from types import SimpleNamespace

import pytest

from terralab3d.domain.atmosphere.calculations import airmass_from_altitude_deg
from terralab3d.domain.atmosphere.lunar_extinction import lunar_optical_depth_rgb
from terralab3d.domain.sky_background.lunar_sky_brightness import (
    REFERENCE_SKY_NL,
    airmass,
    SCATTERING_SCALE,
    estimate_lunar_sky,
)
from terralab3d.domain.sky_background.sky_environment import SkyEnvironmentComposer
from terralab3d.domain.sky_background.solar_direction import sun_direction_enu


def magnitude(phase):
    return -12.73 + 0.026 * phase + 4e-9 * phase**4


def direction(altitude, azimuth=0.0):
    return sun_direction_enu(altitude, azimuth)


def estimate(direction_enu, mag, k, eclipse, turbidity=2.5):
    depth = lunar_optical_depth_rgb(k, turbidity)
    return estimate_lunar_sky(direction_enu, mag, k, eclipse, source_optical_depth_v=depth[1])


def azimuth_at_separation(lunar_alt, sky_alt, separation):
    h_moon, h_sky, rho = map(math.radians, (lunar_alt, sky_alt, separation))
    return math.degrees(math.acos(
        (math.cos(rho) - math.sin(h_moon) * math.sin(h_sky)) /
        (math.cos(h_moon) * math.cos(h_sky))
    ))


@pytest.mark.parametrize("phase,altitude,expected", [(0, 60, 28.75), (90, 60, 2.62), (120, 60, 0.76), (0, 8, 16.59)])
def test_independent_examples(phase, altitude, expected):
    lunar = estimate(direction(altitude), magnitude(phase), 0.20, 1)
    assert lunar is not None
    azimuth = azimuth_at_separation(altitude, 45, 45)
    # La referència KS conserva exactament l'altra massa d'aire per a la dispersió.
    up = direction(altitude)[1]
    correction = 10 ** (-0.4 * 0.20 * (airmass_from_altitude_deg(altitude) - airmass(up)))
    assert lunar.brightness_nl(direction(45, azimuth)) / REFERENCE_SKY_NL == pytest.approx(
        expected * correction, abs=0.018,
    )


def test_limb_horizon_and_eclipse():
    full = estimate(direction(45), magnitude(0), .25, 1)
    eclipse = estimate(direction(45), magnitude(0), .25, .2)
    assert eclipse and full
    same_direction = direction(45)
    assert math.isfinite(full.brightness_nl(same_direction))
    assert full.brightness_nl(same_direction) > full.brightness_nl(direction(45, 60)) > 0
    assert eclipse.brightness_nl(same_direction) == pytest.approx(full.brightness_nl(same_direction) * .2)
    assert full.brightness_nl(direction(-5)) == 0
    assert estimate(direction(0), magnitude(0), .25, 1) is None
    assert estimate(direction(50), float("nan"), .25, 1) is None
    assert estimate(direction(50), None, .25, 1) is None
    assert estimate(direction(50), magnitude(0), 0, 1) is None
    assert estimate(direction(50), magnitude(0), .25, 0) is None
    low = estimate(direction(.01), magnitude(0), .25, 1)
    above = estimate(direction(2), magnitude(0), .25, 1)
    assert low and above and low.scale_nl < above.scale_nl * .001


def test_composer_preserves_moonless_metrics_and_does_not_use_ridge_as_switch():
    composer = SkyEnvironmentComposer()
    sun = SimpleNamespace(direction_enu=direction(-35), horizontal=SimpleNamespace(altitude_deg=-35, azimuth_deg=0))
    moon = SimpleNamespace(direction_enu=direction(8), apparent_magnitude=magnitude(0), horizon_visible=False)
    base = composer.compose(sun, 1)
    active = composer.compose(sun, 2, moon=moon)
    assert base.to_dict()["lunarSky"] is None
    assert active.to_dict()["lunarSky"]["zenithNanoLamberts"] > 0
    depth = active.to_dict()["lunarOpticalDepthRGB"]
    assert depth == pytest.approx((0.15696984564227617, 0.23025850929940458, 0.3663451893657769))
    assert active.lunar_sky is not None
    assert active.lunar_sky.scale_nl == pytest.approx(
        SCATTERING_SCALE * 10 ** (-0.4 * (moon.apparent_magnitude + 16.57))
        * math.exp(-depth[1] * airmass_from_altitude_deg(8)),
    )
    assert active.visibility == base.visibility
    assert (active.bortle_class, active.sqm_zenith) == (base.bortle_class, base.sqm_zenith)
    composer.atmosphere_enabled = False
    disabled = composer.compose(sun, 3, moon=moon)
    assert disabled.lunar_sky is None
    assert disabled.to_dict()["lunarOpticalDepthRGB"] == (0.0, 0.0, 0.0)


def test_same_lunar_flux_reduces_glow_as_the_moon_goes_down():
    altitude = 4.57
    mag = -12.31
    high = estimate(direction(45), mag, .25, 1)
    low = estimate(direction(altitude), mag, .25, 1)
    dust = estimate(direction(altitude), mag, .25, 1, turbidity=6)
    quarter = estimate(direction(altitude), magnitude(90), .25, 1)
    assert high and low and dust and quarter
    depth = lunar_optical_depth_rgb(.25, 2.5)
    assert low.scale_nl / high.scale_nl == pytest.approx(
        math.exp(-depth[1] * (airmass_from_altitude_deg(altitude) - airmass_from_altitude_deg(45)))
    )
    old = SCATTERING_SCALE * 10 ** (-0.4 * (mag + 16.57)) * math.exp(-depth[1] * airmass(direction(altitude)[1]))
    assert 0.22 < low.scale_nl / old < 0.24
    assert dust.scale_nl < low.scale_nl
    assert quarter.scale_nl / low.scale_nl == pytest.approx(10 ** (-0.4 * (magnitude(90) - mag)))
