import math
from types import SimpleNamespace

import pytest

from terralab3d.domain.atmosphere.calculations import airmass_from_altitude_deg
from terralab3d.domain.atmosphere.lunar_extinction import lunar_optical_depth_rgb
from terralab3d.domain.sky_background.lunar_sky_brightness import (
    REFERENCE_SKY_NL,
    airmass, angular_scattering, broad_angular_scattering, sightline_scattering,
    SCATTERING_SCALE,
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
    depth = active.to_dict()["lunarOpticalDepthRGB"]
    assert depth == pytest.approx((0.15696984564227617, 0.23025850929940458, 0.3663451893657769))
    assert active.lunar_sky is not None
    assert active.lunar_sky.scale_nl == pytest.approx(
        SCATTERING_SCALE * 10 ** (-0.4 * (moon.apparent_magnitude + 16.57))
        * 10 ** (-0.4 * .25 * airmass(moon.direction_enu[1])),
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
    high = estimate_lunar_sky(direction(45), mag, .25, 1)
    low = estimate_lunar_sky(direction(altitude), mag, .25, 1)
    quarter = estimate_lunar_sky(direction(altitude), magnitude(90), .25, 1)
    assert high and low and quarter
    assert low.scale_nl / high.scale_nl == pytest.approx(
        10 ** (-0.4 * .25 * (airmass(direction(altitude)[1]) - airmass(direction(45)[1])))
    )
    direct_depth = lunar_optical_depth_rgb(.25, 2.5)[1]
    direct_transmission = math.exp(-direct_depth * airmass_from_altitude_deg(altitude))
    scattering_transmission = 10 ** (-0.4 * .25 * airmass(direction(altitude)[1]))
    assert scattering_transmission > 4 * direct_transmission
    assert quarter.scale_nl / low.scale_nl == pytest.approx(10 ** (-0.4 * (magnitude(90) - mag)))


@pytest.mark.parametrize("moon_alt,sky_alt,separation,phase,measured", [
    (8, 73, 68, 48, 206),
    (10, 52, 45, 48, 380),
    (16, 29, 16, 49, 1255),
])
def test_published_mauna_kea_photometry(moon_alt, sky_alt, separation, phase, measured):
    # Taula 1 KS91, 4 gener 1991. Mateixes condicions que el model empíric,
    # no una validació independent de la seva generalització al Priorat.
    k = .116
    azimuth = azimuth_at_separation(moon_alt, sky_alt, separation)
    los = direction(sky_alt, azimuth)
    lunar = estimate_lunar_sky(direction(moon_alt), magnitude(phase), k, 1)
    assert lunar
    predicted = lunar.brightness_nl(los)
    erroneous_direct_ratio = (
        10 ** (-0.4 * k * (airmass_from_altitude_deg(moon_alt) - airmass(direction(moon_alt)[1])))
    )
    assert abs(predicted - measured) < abs(predicted * erroneous_direct_ratio - measured)
    assert predicted == pytest.approx(measured, rel=.12)


def test_forward_aureole_is_local_bounded_and_does_not_drive_eye_adaptation():
    assert angular_scattering(0) < angular_scattering(1) * 1.3
    assert angular_scattering(1) > 3 * angular_scattering(5)
    assert angular_scattering(5) > 1.8 * angular_scattering(10)
    assert angular_scattering(9.999) == pytest.approx(angular_scattering(10), rel=5e-5)
    for angle in (10, 16, 45, 90, 180):
        assert angular_scattering(angle) == broad_angular_scattering(angle)

    lunar = estimate_lunar_sky(direction(90), magnitude(0), .25, 1)
    assert lunar is not None
    state = lunar.to_dict()
    assert state["zenithNanoLamberts"] > 5 * state["adaptationZenithNanoLamberts"]


def test_aureole_matches_scale_of_published_small_angle_reference():
    # Taula 2 de KS91: fase 30°, Lluna a 30°, direcció 5° més amunt,
    # k=0,172. La taula publica 7.216 nL; el nucli finit redueix l'estimació.
    lunar = estimate_lunar_sky(direction(30), magnitude(30), .172, 1)
    assert lunar is not None
    assert lunar.brightness_nl(direction(35)) == pytest.approx(7216, rel=.13)


@pytest.mark.parametrize("altitude,expected", [(75, 1.0), (30, 1.0), (9, .619), (2, .029)])
def test_forward_transmission_preserves_high_moon_and_extinguishes_low_aureole(altitude, expected):
    lunar = estimate_lunar_sky(direction(altitude), magnitude(0), .25, 1)
    assert lunar is not None
    assert lunar.forward_transmission == pytest.approx(expected, abs=.015)
    assert lunar.to_dict()["forwardTransmission"] == lunar.forward_transmission
    for angle in (0, 2, 5, 6, 8, 10, 15, 45):
        sightline = direction(altitude, azimuth_at_separation(altitude, altitude, angle)) \
            if angle < 180 - 2 * altitude else direction(altitude - angle)
        scale = lunar.scale_nl * sightline_scattering(sightline[1], .25) / SCATTERING_SCALE
        broad = broad_angular_scattering(angle) * scale
        previous = angular_scattering(angle) * scale
        actual = lunar.brightness_nl(sightline)
        assert actual == pytest.approx(broad + lunar.forward_transmission * (previous - broad))
        if angle >= 10 or altitude >= 30:
            assert actual == pytest.approx(previous)
        if angle <= 6:
            assert broad <= actual <= previous * (1 + 1e-10)
