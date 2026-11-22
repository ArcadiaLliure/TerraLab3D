import asyncio
from threading import Event

import numpy as np
import pytest

from terralab3d.application.light_pollution_coordinator import LightPollutionCoordinator
from terralab3d.domain.atmosphere.calculations import airmass_from_altitude_deg
from terralab3d.domain.light_pollution.calculations import resolve_light_pollution_state
from terralab3d.domain.light_pollution.models import LightPollutionEstimate, LightPollutionMode
from terralab3d.domain.light_pollution.viirs_index import (
    AMITGES_INDEX, BARCELONA_INDEX, SUPPORT_M, bortle_from_viirs_index, spatial_emission_index,
)
from terralab3d.domain.stars.calculations import visual_contrast_magnitudes


def test_spatial_index_reads_neighbours_and_distinguishes_missing_area() -> None:
    dark = (0.0, 0.0, 100.0, 100.0)
    assert spatial_emission_index([dark]) == (0, 1)
    nearby, coverage = spatial_emission_index([dark, (30_000, 200, 100, 100)])
    far, _ = spatial_emission_index([dark, (90_000, 200, 100, 100)])
    assert nearby > far > 0
    assert coverage == 1
    assert spatial_emission_index([dark, (SUPPORT_M, 200, 100, 100)]) == (0, 1)
    index, coverage = spatial_emission_index([dark, (30_000, 0, 0, 100)])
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


def test_visual_heuristic_is_monotonic_and_has_documented_anchors() -> None:
    index_points = [0, 1.0, AMITGES_INDEX, (AMITGES_INDEX * BARCELONA_INDEX) ** 0.5, BARCELONA_INDEX, 1e15]
    actual = [bortle_from_viirs_index(index) for index in index_points]
    assert actual == pytest.approx([1, 1, 3, 5.75, 8.5, 9])
    assert sorted(actual) == actual
    for invalid in [-1, float("nan"), float("inf")]:
        with pytest.raises(ValueError):
            bortle_from_viirs_index(invalid)


def test_visual_heuristic_changes_automatic_limit_without_claiming_sqm() -> None:
    estimate = LightPollutionEstimate(
        cause=None, heuristic=True, bortle_equivalent=3.0, zenith_magnitude_limit_v=6.6,
        artificial_brightness_normalized=0.15625,
    )
    state = resolve_light_pollution_state(True, LightPollutionMode.AUTOMATIC, automatic_estimate=estimate)
    assert state.source.value == "dataset"
    assert state.zenith_magnitude_limit == 6.6
    assert state.sqm_zenith is None
    assert estimate.to_dict()["limitingMagnitudeV"] == 6.6
    assert estimate.to_dict()["heuristic"] is True
    assert estimate.to_dict()["uncertaintyMag"] is None


@pytest.mark.parametrize(("bortle", "limit"), [(1, 7.6), (4, 6.1), (7, 4.6), (9, 3.6)])
def test_manual_limits(bortle: int, limit: float) -> None:
    state = resolve_light_pollution_state(True, LightPollutionMode.BORTLE, bortle_value=bortle)
    assert state.zenith_magnitude_limit == pytest.approx(limit)


def test_airmass_and_photometric_band() -> None:
    assert airmass_from_altitude_deg(90) == 1
    assert airmass_from_altitude_deg(-12) == airmass_from_altitude_deg(0) == pytest.approx(37.92, abs=0.01)
    g = np.full(5, 6, dtype=np.float32)
    visual = visual_contrast_magnitudes(g, np.array([0, 2, np.nan, 5, 2]), np.array([1, 2, 3, 4, -5]))
    assert visual is not None
    assert visual.tolist() == pytest.approx([6.02704, 6.74688, 6, 6, 6])
    assert g.tolist() == [6] * 5
