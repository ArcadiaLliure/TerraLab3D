import math
from types import SimpleNamespace

import pytest

from terralab3d.domain.atmosphere.models import AtmosphereState
from terralab3d.domain.sky_background.lunar_sky_brightness import (
    ARCSEC2_PER_STERADIAN, REFERENCE_SKY_NL,
    airmass, estimate_lunar_sky, path_transmission, phase_functions,
)
from terralab3d.domain.sky_background.sky_environment import SkyEnvironmentComposer
from terralab3d.domain.sky_background.solar_direction import sun_direction_enu as direction


def at_separation(altitude, separation):
    h, rho = map(math.radians, (altitude, separation))
    return direction(altitude, math.degrees(math.acos(
        (math.cos(rho) - math.sin(h)**2) / math.cos(h)**2)))


def test_normalized_and_separate_angular_components():
    n = 4000
    integral = [0.0, 0.0]
    for i in range(n):
        for j, p in enumerate(phase_functions(-1 + 2*(i+.5)/n)):
            integral[j] += p * 4*math.pi/n
    assert integral == pytest.approx((1, 1), abs=3e-6)
    r0, m0 = phase_functions(1)
    r15, m15 = phase_functions(math.cos(math.radians(15)))
    assert 1 < r0/r15 < 1.1
    assert r0/r15 < m0/m15 < 1.5


@pytest.mark.parametrize("depth,xm,x", [
    (.23, 1, 1), (.23, 6, 6 + 1e-8), (.23, 12, 4), (.44, 1.1, 23), (0, 8, 13),
])
def test_two_leg_column_matches_quadrature(depth, xm, x):
    n = 5000
    integral = x * sum(
        math.exp(-depth * (xm * (1-(i+.5)/n) + x * (i+.5)/n))
        for i in range(n)
    ) / n
    assert path_transmission(depth, xm, x) == pytest.approx(integral, rel=3e-7)
    assert path_transmission(depth, xm, x)/x == pytest.approx(path_transmission(depth, x, xm)/xm)


def test_phase_eclipse_and_invalid_inputs():
    pos = direction(45, 0)
    full = estimate_lunar_sky(pos, -12.7, .25, 1)
    quarter = estimate_lunar_sky(pos, -10.37, .25, 1)
    eclipse = estimate_lunar_sky(pos, -12.7, .25, .2)
    assert full and quarter and eclipse
    assert full.incident_ratio == pytest.approx(10**(.4*(21.5 + 12.7))/ARCSEC2_PER_STERADIAN)
    assert quarter.brightness_nl(pos) / full.brightness_nl(pos) == pytest.approx(10**(-.4*2.33))
    assert eclipse.brightness_nl(pos) == pytest.approx(full.brightness_nl(pos)*.2)
    assert full.brightness_nl(direction(-5, 0)) == 0
    for args in [(pos, math.nan, .25, 1), (pos, None, .25, 1), (pos, -12, 0, 1),
                 (pos, -12, .25, 0), (direction(0, 0), -12, .25, 1)]:
        assert estimate_lunar_sky(*args) is None
    low = estimate_lunar_sky(direction(.01, 0), -12.7, .25, 1)
    above = estimate_lunar_sky(direction(2, 0), -12.7, .25, 1)
    assert low and above and low.incident_ratio < above.incident_ratio*.001


@pytest.mark.parametrize("altitude", [9, 45, 75])
def test_haze_changes_anisotropy_and_colour_without_fixed_halo(altitude):
    pos = direction(altitude, 0)
    clear = estimate_lunar_sky(pos, -12.45, .25, 1, 2.5)
    mist = estimate_lunar_sky(pos, -12.45, .25, 1, 6)
    assert clear and mist
    far = at_separation(altitude, 25)
    assert mist.aerosol_depth_rgb[1] > clear.aerosol_depth_rgb[1]
    assert mist.molecular_depth_rgb == clear.molecular_depth_rgb
    assert mist.brightness_nl(pos)/mist.brightness_nl(far) > clear.brightness_nl(pos)/clear.brightness_nl(far)
    x = airmass(pos[1])
    r, m = phase_functions(1)
    clr = [clear._channel(i, x, r, m) for i in range(3)]
    hazy = [mist._channel(i, x, r, m) for i in range(3)]
    assert hazy[0]/hazy[2] > clr[0]/clr[2]
    assert clear.brightness_nl(at_separation(altitude, .6)) == pytest.approx(clear.brightness_nl(pos), rel=.002)
    assert mist.brightness_nl(far) > 0


def test_backend_reference_and_zenith_adaptation():
    moon = estimate_lunar_sky(direction(45, 0), -12.5, .25, 1)
    assert moon
    assert moon.brightness_nl(direction(45, 0))/REFERENCE_SKY_NL == pytest.approx(80.805, rel=1e-4)
    high = estimate_lunar_sky(direction(90, 0), -12.5, .25, 1)
    assert high
    snap = high.to_dict()
    assert snap["zenithNanoLamberts"] > 4 * snap["adaptationZenithNanoLamberts"]
    assert snap["adaptationZenithNanoLamberts"] > 0


def test_composer_preserves_moonless_metrics_bortle_and_disc_extinction():
    composer = SkyEnvironmentComposer()
    sun = SimpleNamespace(direction_enu=direction(-35, 0), horizontal=SimpleNamespace(altitude_deg=-35, azimuth_deg=0))
    moon = SimpleNamespace(direction_enu=direction(8, 0), apparent_magnitude=-12.5, horizon_visible=False)
    base = composer.compose(sun, 1)
    active = composer.compose(sun, 2, moon=moon)
    assert base.to_dict()["lunarSky"] is None
    assert active.to_dict()["lunarSky"]["zenithNanoLamberts"] > 0
    assert active.to_dict()["lunarOpticalDepthRGB"] == pytest.approx(
        (0.15696984564227617, 0.23025850929940458, 0.3663451893657769))
    assert active.visibility == base.visibility
    assert (active.bortle_class, active.sqm_zenith) == (base.bortle_class, base.sqm_zenith)
    composer.bortle_value = 8.0
    assert composer.compose(sun, 3, moon=moon).lunar_sky == active.lunar_sky
    hazy = SkyEnvironmentComposer(AtmosphereState(turbidity=6)).compose(sun, 4, moon=moon)
    assert hazy.lunar_sky != active.lunar_sky
    composer.atmosphere_enabled = False
    disabled = composer.compose(sun, 5, moon=moon)
    assert disabled.lunar_sky is None
    assert disabled.to_dict()["lunarOpticalDepthRGB"] == (0.0, 0.0, 0.0)
