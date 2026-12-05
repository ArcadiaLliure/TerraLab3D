from datetime import datetime, timezone

import pytest

from terralab3d.application.solar_system_preview import (
    PREVIEW_BODY_IDS,
    SolarSystemPreviewService,
)
from terralab3d.domain.eclipses.models import (
    ApparentEventBody,
    AstronomicalEventEphemeris,
    GeometryQuality,
)
from terralab3d.domain.solar_system.models import ScientificObserver


def test_preview_uses_lightweight_topocentric_positions() -> None:
    instant = datetime(2026, 9, 1, 12, tzinfo=timezone.utc)

    class FakeEphemeris:
        requested_body_ids: tuple[str, ...] = ()

        def event_ephemeris(
            self,
            utc: datetime,
            observer: ScientificObserver,
            body_ids: tuple[str, ...] = ("sun", "moon"),
            *,
            include_lunar_shadow_geometry: bool = False,
            include_body_orientation: bool = True,
            include_lunar_orientation: bool = False,
            allow_unknown_radius: bool = False,
            optional_body_ids: tuple[str, ...] = (),
        ) -> AstronomicalEventEphemeris:
            assert utc == instant
            assert observer.latitude_deg == 41.2
            assert include_lunar_shadow_geometry
            assert not include_body_orientation
            assert include_lunar_orientation
            assert allow_unknown_radius
            assert body_ids == ("sun", "moon")
            self.requested_body_ids = (*body_ids, *optional_body_ids)
            return AstronomicalEventEphemeris(
                timestamp_utc=utc,
                observer_latitude_deg=observer.latitude_deg,
                observer_longitude_deg=observer.longitude_deg,
                observer_elevation_m=observer.elevation_m,
                kernel_generation="test",
                source="SPICE lightweight test",
                quality=GeometryQuality.SCIENTIFIC,
                bodies=(
                    ApparentEventBody(
                        body_id="sun",
                        naif_id=10,
                        direction_icrf=(1.0, 0.0, 0.0),
                        direction_enu=(1.0, 0.0, 0.0),
                        distance_km=149_597_870.0,
                        angular_radius_deg=0.266,
                        altitude_deg=0.0,
                        physical_radius_km=695_700.0,
                    ),
                    ApparentEventBody(
                        body_id="moon",
                        naif_id=301,
                        direction_icrf=(-1.0, 0.0, 0.0),
                        direction_enu=(0.0, 1.0, 0.0),
                        distance_km=384_400.0,
                        angular_radius_deg=0.259,
                        altitude_deg=90.0,
                        physical_radius_km=1_737.4,
                        lunar_body_to_enu_quaternion=(0.0, 0.0, 0.0, 1.0),
                    ),
                    ApparentEventBody(
                        body_id="naif-501",
                        naif_id=501,
                        direction_icrf=(0.0, 1.0, 0.0),
                        direction_enu=(-1.0, 0.0, 0.0),
                        distance_km=628_000_000.0,
                        angular_radius_deg=0.0,
                        altitude_deg=0.0,
                        physical_radius_km=0.0,
                    ),
                ),
                earth_to_sun_icrf_km=(149_597_870.0, 0.0, 0.0),
                earth_to_moon_icrf_km=(-384_400.0, 0.0, 0.0),
                observer_position_icrf_km=(0.0, 0.0, 0.0),
            )

    ephemeris = FakeEphemeris()
    preview = SolarSystemPreviewService(ephemeris).calculate(
        instant,
        ScientificObserver(41.2, 0.8, 377.0),
        generation=7,
        observer_generation=3,
        additional_body_ids=("naif-501",),
    )

    assert ephemeris.requested_body_ids == PREVIEW_BODY_IDS + ("naif-501",)
    assert preview.generation == 7
    assert preview.observer_generation == 3
    assert preview.bodies[0].azimuth_deg == pytest.approx(90.0)
    assert preview.bodies[1].illumination_fraction == pytest.approx(1.0, abs=1e-4)
    assert preview.bodies[1].apparent_magnitude is not None
    assert preview.bodies[1].apparent_magnitude < -12.0
    assert preview.event.lunar.mean_lunar_light_transmission < 1.0
    assert preview.bodies[2].body_id == "naif-501"
    assert preview.bodies[2].direction_enu == (-1.0, 0.0, 0.0)
    wire = preview.to_dict()["bodies"]
    assert wire[0]["directionENU"] == [1.0, 0.0, 0.0]
    assert wire[1]["lunarBodyToENUQuaternion"] == (0.0, 0.0, 0.0, 1.0)
    assert all("lunarBodyToENUQuaternion" not in wire[i] for i in (0, 2))


def test_preview_preserves_moon_and_planets_when_optional_spk_is_missing():
    from terralab3d.infrastructure.adapters.ephemeris.spice_adapter import SpiceEphemerisAdapter
    from terralab3d.infrastructure.adapters.file_assets.solar_system import ManagedSolarSystemAssets

    assets = ManagedSolarSystemAssets()
    if not assets.kernel_manifest_path or assets.satellite_catalog is None:
        pytest.skip("Recursos SPICE gestionats no disponibles")
    adapter = SpiceEphemerisAdapter(assets.kernel_manifest_path, assets.satellite_catalog)
    try:
        service = SolarSystemPreviewService(adapter)
        observer = ScientificObserver(41.212403, 0.807272, 378.5)
        first = datetime(2026, 12, 21, 21, 12, 34, tzinfo=timezone.utc)
        second = first.replace(hour=22)
        def preview_at(t, generation):
            return {body.body_id: body.direction_enu for body in service.calculate(
                t, observer, generation=generation, observer_generation=1,
                additional_body_ids=("naif-999999999",),
            ).bodies}
        a, b = preview_at(first, 1), preview_at(second, 2)
        assert "naif-999999999" not in a
        for ident in ("sun", "moon", "mercury", "venus"):
            assert a[ident] != b[ident]
    finally:
        adapter.close()


def test_preview_lunar_orientation_matches_authoritative_spice_at_same_instant():
    from terralab3d.infrastructure.adapters.ephemeris.spice_adapter import SpiceEphemerisAdapter
    from terralab3d.infrastructure.adapters.file_assets.solar_system import ManagedSolarSystemAssets

    assets = ManagedSolarSystemAssets()
    if not assets.kernel_manifest_path or assets.satellite_catalog is None:
        pytest.skip("Recursos SPICE gestionats no disponibles")
    adapter = SpiceEphemerisAdapter(assets.kernel_manifest_path, assets.satellite_catalog)
    try:
        service = SolarSystemPreviewService(adapter)
        observer = ScientificObserver(41.212403, 0.807272, 378.5)
        quaternions = []
        for i, (hour, minute) in enumerate(((18, 25), (22, 8)), start=1):
            t = datetime(2026, 12, 22, hour, minute, tzinfo=timezone.utc)
            exact = adapter.snapshot(t, observer).moon
            assert exact is not None
            if exact.orientation is None or exact.orientation.body_to_enu_quaternion is None:
                pytest.skip("Nuclis d’orientació lunar DE421 no disponibles")
            reference = exact.orientation.body_to_enu_quaternion
            bodies = service.calculate(t, observer, generation=i, observer_generation=1).to_dict()["bodies"]
            preview = next(body["lunarBodyToENUQuaternion"] for body in bodies if body["id"] == "moon")
            assert abs(sum(a * b for a, b in zip(preview, reference, strict=True))) == pytest.approx(1, abs=1e-12)
            quaternions.append(preview)
        # No és una còpia del quaternió del principi de l’arrossegament.
        assert abs(sum(a * b for a, b in zip(*quaternions, strict=True))) < 0.99
    finally:
        adapter.close()
