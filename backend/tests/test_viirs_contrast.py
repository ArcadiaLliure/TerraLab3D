import asyncio
from threading import Event

import numpy as np
import pytest

from terralab3d.application.light_pollution_coordinator import LightPollutionCoordinator
from terralab3d.domain.atmosphere.calculations import airmass_from_altitude_deg
from terralab3d.domain.light_pollution.calculations import resolve_light_pollution_state, sqm_to_bortle, sqm_to_naked_eye_limit
from terralab3d.domain.light_pollution.models import LightPollutionEstimate, LightPollutionMode
from terralab3d.domain.light_pollution.viirs_index import (
    CALIBRATION_ID, SUPPORT_M, artificial_to_natural_ratio, has_xocl_support,
    spatial_emission_index, zenith_sqm_from_ratio,
)
from terralab3d.domain.stars.calculations import visual_contrast_magnitudes


def test_spatial_index_reads_neighbours_and_distinguishes_missing_area() -> None:
    dark = (0.0, 0.0, 100.0, 100.0)
    assert spatial_emission_index([dark]) == (0, 1)
    nearby, coverage = spatial_emission_index([dark, (1_000, 200, 100, 100)])
    far, _ = spatial_emission_index([dark, (10_000, 200, 100, 100)])
    assert nearby > far > 0
    assert coverage == 1
    assert spatial_emission_index([dark, (SUPPORT_M, 200, 100, 100)]) == (0, 1)
    index, coverage = spatial_emission_index([dark, (10_000, 0, 0, 100)])
    assert index == 0 and 0 < coverage < 1


def test_stale_request_is_cancelled_and_only_latest_location_publishes() -> None:
    async def scenario() -> None:
        started = Event()
        output: list[LightPollutionEstimate] = []
        published = asyncio.Event()

        class Estimator:
            def estimate(self, latitude, longitude, *, cancelled):
                if latitude == 1:
                    started.set()
                    assert change.wait(2)
                    assert cancelled()
                return LightPollutionEstimate(relative_index=latitude)

        change = Event()

        async def publish(estimate: LightPollutionEstimate) -> None:
            output.append(estimate)
            published.set()

        coordinator = LightPollutionCoordinator(Estimator(), publish)
        coordinator.request(1, 0)
        assert await asyncio.to_thread(started.wait, 2)
        coordinator.request(2, 0)
        coordinator.request(3, 0)
        change.set()
        await asyncio.wait_for(published.wait(), timeout=2)
        await coordinator.close()
        assert [item.relative_index for item in output] == [3]

    asyncio.run(scenario())


def test_unavailable_data_cannot_supply_numerical_contrast() -> None:
    estimate = LightPollutionEstimate(cause="nodata", bortle_equivalent=3)
    state = resolve_light_pollution_state(True, LightPollutionMode.AUTOMATIC, automatic_estimate=estimate)
    assert state.source.value == "unavailable"
    assert state.bortle_class is None and state.sqm_zenith is None
    assert estimate.to_dict()["limitingMagnitudeV"] is None
    assert resolve_light_pollution_state(False, LightPollutionMode.BORTLE).bortle_class is None


def test_power_model_adds_natural_background_and_derives_visual_values() -> None:
    index_points = [0, 7_853_698.920445905, 70_220_920.47264968, 6_519_177_879.97797, 1e12]
    actual = [zenith_sqm_from_ratio(artificial_to_natural_ratio(index)) for index in index_points]
    assert sorted(actual, reverse=True) == actual
    assert actual[:4] == pytest.approx([22.0, 21.82028, 21.12685, 17.43032], abs=1e-5)
    assert zenith_sqm_from_ratio(1) == pytest.approx(21.247425)
    assert sqm_to_bortle(actual[2]) == 4
    assert sqm_to_naked_eye_limit(actual[2]) == pytest.approx(6.1865, abs=1e-4)
    for invalid in [-1, float("nan"), float("inf")]:
        with pytest.raises(ValueError):
            artificial_to_natural_ratio(invalid)


def test_initial_calibration_and_extrapolation_are_distinct() -> None:
    assert has_xocl_support(41.21746, 0.81820, 70_220_920)
    assert has_xocl_support(42.05169, 0.72969, 7_851_849.619587040)
    assert not has_xocl_support(41.21746, 0.81820, 1)
    assert not has_xocl_support(40.4168, -3.7038, 162_753_208)
    estimate = LightPollutionEstimate(
        cause=None, empirical_support=True, calibration_id=CALIBRATION_ID,
        sqm_zenith=21.17437, bortle_equivalent=4, zenith_magnitude_limit_v=6.21258,
        artificial_brightness_normalized=0.22167,
    )
    state = resolve_light_pollution_state(True, LightPollutionMode.AUTOMATIC, automatic_estimate=estimate)
    assert state.source.value == "dataset"
    assert state.zenith_magnitude_limit == 6.21258
    assert state.sqm_zenith == 21.17437
    assert estimate.to_dict()["limitingMagnitudeV"] == 6.21258
    assert estimate.to_dict()["calibrationId"] == CALIBRATION_ID
    assert estimate.to_dict()["empiricalSupport"] is True
    assert estimate.to_dict()["heuristic"] is False
    assert estimate.to_dict()["uncertaintyMag"] is None


@pytest.mark.parametrize(("bortle", "limit"), [(1, 7.6), (4, 6.1), (7, 4.6), (9, 3.6)])
def test_manual_limits(bortle: int, limit: float) -> None:
    state = resolve_light_pollution_state(True, LightPollutionMode.BORTLE, bortle_value=bortle)
    assert state.zenith_magnitude_limit == pytest.approx(limit)


def test_airmass_and_photometric_band() -> None:
    assert airmass_from_altitude_deg(90) == 1
    assert airmass_from_altitude_deg(-12) == airmass_from_altitude_deg(0) == pytest.approx(37.92, abs=0.01)
    g = np.full(5, 6, dtype=np.float32)
    visual = visual_contrast_magnitudes(g, np.array([0, 2, np.nan, 5, 2]), np.array([True, True, True, True, False]))
    assert visual is not None
    assert visual.tolist() == pytest.approx([6.02704, 6.74688, 6, 6, 6])
    assert g.tolist() == [6] * 5
