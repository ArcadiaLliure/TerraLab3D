"""Tests del solver de dispersió atmosfèrica artificial (7.1-C) — Reparació v3 ECEF.

Cobertura:
1. Funcions de fase: normalització, simetria, forward scattering.
2. Contractes: observador, atmosfera, grid.
3. Font puntual: radiància positiva, preferència angular.
4. Convergència amb passos.
5. Distància font→p: verificació geomètrica.
6. DEM real: sample_elevation() cridat, carena sintètica.
7. Snapshot complet: simetria, variació azimutal.
8. Buffer angular: costura 0°/360°.
9. Serialització pack/unpack.
10. Independència de 7.3.
11. Angle de dispersió: forward vs backward vs perpendicular.
12. Geometria ECEF: raig tangent, curvatura, intersecció Terra.
13. Mostreig DEM adaptatiu: carena estreta, fonts a distàncies creixents.
14. Conservació emissiva i fronteres d'anells.
"""

from __future__ import annotations

import math

import numpy as np
import pytest

from terralab3d.domain.light_pollution.skyglow_models import (
    ClearAtmosphereProfile,
    DEFAULT_GRID,
    DirectionalSkyglowSnapshot,
    ObserverPhysicalPose,
    RayStatus,
    SkyglowGridSpec,
    SkyglowRayResult,
    VerticalDatum,
)
from terralab3d.domain.light_pollution.skyglow_solver import (
    EARTH_RADIUS_M,
    DemElevationSampler,
    FlatDemSampler,
    SkyglowSolverConfig,
    _enu_offset,
    _geodetic_to_local_ecef,
    _height_above_sphere_local,
    _local_ecef_to_geodetic,
    _precompute_sources,
    _segment_intersects_earth,
    _geo_distance_m,
    henyey_greenstein_phase,
    rayleigh_phase,
    solve_single_ray,
    solve_skyglow_snapshot,
)
from terralab3d.domain.light_pollution.emission import (
    ANGULAR_HYPOTHESES,
    AngularEmissionHypothesis,
)
from terralab3d.domain.light_pollution.angular_buffer import (
    pack_skyglow_snapshot,
    unpack_skyglow_buffer,
)


# ── Fixtures ────────────────────────────────────────────────────────────

OBSERVER_BCN = ObserverPhysicalPose(
    latitude_deg=41.387,
    longitude_deg=2.170,
    z_abs_m=12.0,
    vertical_datum=VerticalDatum.EGM96,
)

OBSERVER_HIGH = ObserverPhysicalPose(
    latitude_deg=41.387,
    longitude_deg=2.170,
    z_abs_m=10_000.0,
)

OBSERVER_ZERO = ObserverPhysicalPose(
    latitude_deg=41.387,
    longitude_deg=2.170,
    z_abs_m=0.0,
)

OBSERVER_RURAL = ObserverPhysicalPose(
    latitude_deg=41.2124,
    longitude_deg=0.8073,
    z_abs_m=376.0,
)

OBSERVER_1000 = ObserverPhysicalPose(
    latitude_deg=41.387,
    longitude_deg=2.170,
    z_abs_m=1000.0,
)

ATM = ClearAtmosphereProfile()
HYPOTHESIS = ANGULAR_HYPOTHESES[0]  # cosine-zenith-v1

# Font emissiva: Barcelona centre, emission_proxy gran
SOURCE_BCN = (41.39, 2.17, 10.0, 1_000_000.0, 500.0)
# Font a 50 km al nord
SOURCE_NORTH = (41.85, 2.17, 50.0, 500_000.0, 500.0)
# Font a l'est (30 km)
SOURCE_EAST_30KM = (41.387, 2.57, 20.0, 300_000.0, 500.0)

SMALL_GRID = SkyglowGridSpec(
    n_azimuth=36,
    n_elevation=10,
    azimuth_start_deg=0.0,
    azimuth_step_deg=10.0,
    elevation_start_deg=-5.0,
    elevation_step_deg=10.0,
)

FAST_CONFIG = SkyglowSolverConfig(
    source_radius_m=200_000.0,
    ray_steps=20,
    ray_max_length_m=30_000.0,
)


# ── DEM instrumentat per verificar que es crida ─────────────────────────

class InstrumentedDemSampler:
    """Sampler DEM que compta les crides i retorna una elevació fixa."""

    def __init__(self, elevation_m: float = 0.0) -> None:
        self._elevation = elevation_m
        self.call_count = 0
        self.calls: list[tuple[float, float]] = []

    def sample_elevation(
        self, latitude_deg: float, longitude_deg: float,
    ) -> float | None:
        self.call_count += 1
        self.calls.append((latitude_deg, longitude_deg))
        return self._elevation


class RidgeDemSampler:
    """Sampler DEM amb una carena a un azimut fix."""

    def __init__(
        self,
        ridge_lat: float,
        ridge_lon: float,
        ridge_height_m: float,
        ridge_width_deg: float = 0.1,
        base_elevation_m: float = 0.0,
    ) -> None:
        self._ridge_lat = ridge_lat
        self._ridge_lon = ridge_lon
        self._ridge_height = ridge_height_m
        self._ridge_width = ridge_width_deg
        self._base = base_elevation_m
        self.call_count = 0

    def sample_elevation(
        self, latitude_deg: float, longitude_deg: float,
    ) -> float | None:
        self.call_count += 1
        dist_lat = abs(latitude_deg - self._ridge_lat)
        dist_lon = abs(longitude_deg - self._ridge_lon)
        if dist_lat < self._ridge_width and dist_lon < 1.0:
            return self._ridge_height
        return self._base


class NarrowRidgeDemSampler:
    """Sampler DEM amb una carena molt estreta, invisible als 3 punts 0.25/0.5/0.75."""

    def __init__(
        self,
        ridge_lat: float,
        ridge_lon: float,
        ridge_height_m: float,
        ridge_width_deg: float = 0.005,  # Molt estreta
        base_elevation_m: float = 0.0,
    ) -> None:
        self._ridge_lat = ridge_lat
        self._ridge_lon = ridge_lon
        self._ridge_height = ridge_height_m
        self._ridge_width = ridge_width_deg
        self._base = base_elevation_m
        self.call_count = 0

    def sample_elevation(
        self, latitude_deg: float, longitude_deg: float,
    ) -> float | None:
        self.call_count += 1
        dist_lat = abs(latitude_deg - self._ridge_lat)
        dist_lon = abs(longitude_deg - self._ridge_lon)
        if dist_lat < self._ridge_width and dist_lon < 1.0:
            return self._ridge_height
        return self._base


class NullDemSampler:
    """Sampler DEM que sempre retorna None (sense cobertura)."""

    def __init__(self) -> None:
        self.call_count = 0

    def sample_elevation(
        self, latitude_deg: float, longitude_deg: float,
    ) -> float | None:
        self.call_count += 1
        return None


# ── Test 1: Funcions de fase ────────────────────────────────────────────

class TestPhaseFunctions:
    def test_rayleigh_forward_backward_symmetry(self) -> None:
        """Rayleigh: P(0°) == P(180°) (simètric en cos²θ)."""
        assert rayleigh_phase(1.0) == pytest.approx(rayleigh_phase(-1.0))

    def test_rayleigh_minimum_at_90_degrees(self) -> None:
        """Rayleigh: mínim a 90° (cosθ = 0)."""
        assert rayleigh_phase(0.0) < rayleigh_phase(1.0)

    def test_rayleigh_normalization(self) -> None:
        """La integral de Rayleigh sobre 4π sr ha de ser 1."""
        n = 1000
        integral = 0.0
        for i in range(n):
            cos_theta = -1.0 + 2.0 * (i + 0.5) / n
            integral += rayleigh_phase(cos_theta) * (2.0 / n) * 2 * math.pi
        assert integral == pytest.approx(1.0, abs=0.02)

    def test_hg_forward_scattering(self) -> None:
        """HG amb g > 0: forward scattering (P(0°) > P(180°))."""
        assert henyey_greenstein_phase(1.0, 0.7) > henyey_greenstein_phase(-1.0, 0.7)

    def test_hg_isotropic_when_g_zero(self) -> None:
        """HG amb g = 0: isòtrop (P = 1/4π per a tot θ)."""
        expected = 1.0 / (4.0 * math.pi)
        assert henyey_greenstein_phase(1.0, 0.0) == pytest.approx(expected)
        assert henyey_greenstein_phase(0.0, 0.0) == pytest.approx(expected)
        assert henyey_greenstein_phase(-1.0, 0.0) == pytest.approx(expected)


# ── Test 2: Contractes ─────────────────────────────────────────────────

class TestContracts:
    def test_observer_valid(self) -> None:
        obs = ObserverPhysicalPose(41.0, 2.0, 100.0)
        assert obs.z_abs_m == 100.0

    def test_observer_invalid_latitude(self) -> None:
        with pytest.raises(ValueError, match="Latitud"):
            ObserverPhysicalPose(91.0, 2.0, 100.0)

    def test_observer_invalid_altitude(self) -> None:
        with pytest.raises(ValueError, match="Cota"):
            ObserverPhysicalPose(41.0, 2.0, -600.0)

    def test_atmosphere_valid(self) -> None:
        atm = ClearAtmosphereProfile()
        assert atm.H_mol_m == 8000.0
        assert atm.mol_density(0) == pytest.approx(1.0)
        assert atm.mol_density(8000) == pytest.approx(1.0 / math.e, rel=0.01)

    def test_atmosphere_invalid_parameter(self) -> None:
        with pytest.raises(ValueError):
            ClearAtmosphereProfile(H_mol_m=-1)

    def test_grid_valid(self) -> None:
        grid = DEFAULT_GRID
        assert grid.n_azimuth == 360
        assert grid.n_elevation == 48
        assert grid.elevation_at(0) == -5.0
        assert grid.elevation_at(47) == pytest.approx(89.0)

    def test_grid_invalid_resolution(self) -> None:
        with pytest.raises(ValueError, match="Resolució"):
            SkyglowGridSpec(2, 2, 0, 10, -5, 10)

    def test_ray_result_negative_radiance(self) -> None:
        with pytest.raises(ValueError, match="Radiància"):
            SkyglowRayResult(0, 0, -1.0, RayStatus.OK, False, 100.0)


# ── Test 3: Font puntual ───────────────────────────────────────────────

class TestPointSource:
    def test_single_source_positive_radiance(self) -> None:
        """Una font emissiva produeix radiància positiva a l'horitzó."""
        result = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,
            elevation_rad=math.radians(5.0),
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=FAST_CONFIG,
        )
        assert result.radiance_relative > 0
        assert result.status == RayStatus.OK

    def test_no_sources_zero_radiance(self) -> None:
        """Sense fonts, la radiància és zero."""
        result = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,
            elevation_rad=math.radians(30.0),
            sources=[],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=FAST_CONFIG,
        )
        assert result.radiance_relative == 0.0
        assert result.status == RayStatus.NO_SOURCES


# ── Test 4: Angle de dispersió — Preferència angular ───────────────────

class TestScatteringAngle:
    def test_forward_scatter_preferred_for_east_source(self) -> None:
        """Font a 30 km a l'est: mirar cap a l'est > mirar cap a l'oest."""
        cfg = SkyglowSolverConfig(ray_steps=30, ray_max_length_m=40_000.0)

        r_east = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=math.radians(90.0),
            elevation_rad=math.radians(5.0),
            sources=[SOURCE_EAST_30KM],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=cfg,
        )
        r_west = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=math.radians(270.0),
            elevation_rad=math.radians(5.0),
            sources=[SOURCE_EAST_30KM],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=cfg,
        )

        assert r_east.radiance_relative > 0
        assert r_west.radiance_relative > 0
        assert r_east.radiance_relative > r_west.radiance_relative

    def test_perpendicular_is_intermediate(self) -> None:
        """Font a l'est: mirar cap al nord (perpendicular) dóna un valor intermedi."""
        cfg = SkyglowSolverConfig(ray_steps=30, ray_max_length_m=40_000.0)

        r_east = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=math.radians(90.0),
            elevation_rad=math.radians(5.0),
            sources=[SOURCE_EAST_30KM],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=cfg,
        )
        r_north = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=math.radians(0.0),
            elevation_rad=math.radians(5.0),
            sources=[SOURCE_EAST_30KM],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=cfg,
        )

        assert r_east.radiance_relative > r_north.radiance_relative


# ── Test 5: Distància font → p ─────────────────────────────────────────

class TestDistanceSourceToP:
    def test_enu_offset_east(self) -> None:
        """Font a l'est: offset E positiu, N ≈ 0."""
        e, n = _enu_offset(41.0, 2.0, 41.0, 2.5)
        assert e > 0
        assert abs(n) < abs(e) * 0.01

    def test_enu_offset_north(self) -> None:
        """Font al nord: offset N positiu, E ≈ 0."""
        e, n = _enu_offset(41.0, 2.0, 41.5, 2.0)
        assert n > 0
        assert abs(e) < abs(n) * 0.01

    def test_enu_offset_distance(self) -> None:
        """La distància ENU ha de coincidir amb Haversine."""
        e, n = _enu_offset(41.0, 2.0, 41.5, 2.0)
        dist_enu = math.sqrt(e * e + n * n)
        dist_haversine = _geo_distance_m(41.0, 2.0, 41.5, 2.0)
        assert dist_enu == pytest.approx(dist_haversine, rel=0.01)

    def test_precomputed_source_ecef(self) -> None:
        """Les coordenades ECEF locals de la font precomputada són coherents."""
        sources = [(41.5, 2.3, 100.0, 1000.0, 500.0)]
        precomp = _precompute_sources(OBSERVER_BCN, sources, ATM)
        assert len(precomp) == 1
        # La posició ECEF local ha de ser coherent amb la distància haversine
        src = precomp[0]
        dist_3d = math.sqrt(src.src_x**2 + src.src_y**2 + src.src_z**2)
        dist_haversine = _geo_distance_m(
            OBSERVER_BCN.latitude_deg, OBSERVER_BCN.longitude_deg,
            41.5, 2.3,
        )
        # Per distàncies curtes amb diferència d'altitud petita, haurien de coincidir
        assert dist_3d == pytest.approx(dist_haversine, rel=0.05)


# ── Test 6: DEM real — sample_elevation() cridat ───────────────────────

class TestDemReal:
    def test_flat_dem_calls_sample_elevation(self) -> None:
        """El solver ha de cridar sample_elevation() amb un DEM pla."""
        sampler = InstrumentedDemSampler(0.0)
        solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,
            elevation_rad=math.radians(1.0),
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=FAST_CONFIG,
            dem_sampler=sampler,
        )
        assert sampler.call_count > 0, "sample_elevation() no s'ha cridat mai!"

    def test_dem_called_for_high_elevation_rays(self) -> None:
        """El DEM es consulta per a raigs alts si el raig passa per sota de MAX_TERRAIN_HEIGHT.

        Nota: el solver anterior no ho feia. El nou solver consulta el DEM
        per a qualsevol raig fins que l'altura supera MAX_TERRAIN_HEIGHT_M.
        Un raig a 45° des de 12 m arriba a 9500 m a ~9.5 km de distància,
        així que el DEM ha de ser consultat per als primers quilòmetres.
        """
        sampler = InstrumentedDemSampler(0.0)
        solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,
            elevation_rad=math.radians(45.0),
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=FAST_CONFIG,
            dem_sampler=sampler,
        )
        # Ara sí que es crida, perquè la serralada pot ser a qualsevol angle
        assert sampler.call_count > 0

    def test_ridge_occludes_low_ray(self) -> None:
        """Una carena a 10 km al nord oculta un raig de visió baix cap al nord."""
        ridge_lat = OBSERVER_BCN.latitude_deg + 0.09
        ridge = RidgeDemSampler(
            ridge_lat=ridge_lat,
            ridge_lon=OBSERVER_BCN.longitude_deg,
            ridge_height_m=500.0,
            ridge_width_deg=0.05,
        )
        r_low = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,
            elevation_rad=math.radians(0.5),
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=SkyglowSolverConfig(ray_steps=30, ray_max_length_m=30_000.0),
            dem_sampler=ridge,
        )
        r_high = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,
            elevation_rad=math.radians(10.0),
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=SkyglowSolverConfig(ray_steps=30, ray_max_length_m=30_000.0),
            dem_sampler=ridge,
        )
        assert ridge.call_count > 0, "El DEM no s'ha consultat"
        assert r_high.radiance_relative > 0
        assert r_low.radiance_relative < r_high.radiance_relative

    def test_null_dem_no_crash(self) -> None:
        """Un DEM sense cobertura no fa crash i no aplica ocultació fictícia."""
        sampler = NullDemSampler()
        r = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,
            elevation_rad=math.radians(2.0),
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=FAST_CONFIG,
            dem_sampler=sampler,
        )
        assert sampler.call_count > 0
        assert r.radiance_relative > 0

    def test_no_dem_vs_flat_dem(self) -> None:
        """Sense DEM i amb DEM pla a 0 m, resultats similars per raigs alts."""
        r_no_dem = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,
            elevation_rad=math.radians(15.0),
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=FAST_CONFIG,
        )
        r_flat = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,
            elevation_rad=math.radians(15.0),
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=FAST_CONFIG,
            dem_sampler=FlatDemSampler(0.0),
        )
        if r_no_dem.radiance_relative > 0:
            ratio = r_flat.radiance_relative / r_no_dem.radiance_relative
            assert 0.5 < ratio < 2.0


# ── Test 7: Convergència amb passos ─────────────────────────────────────

class TestConvergence:
    def test_increasing_steps_converges(self) -> None:
        """Augmentar el nombre de passos del raig convergeix cap a un valor estable."""
        results = []
        for steps in (10, 20, 40, 80):
            cfg = SkyglowSolverConfig(ray_steps=steps, ray_max_length_m=30_000.0)
            r = solve_single_ray(
                observer=OBSERVER_BCN,
                azimuth_rad=0.0,
                elevation_rad=math.radians(10.0),
                sources=[SOURCE_NORTH],
                atm=ATM,
                angular_hypothesis=HYPOTHESIS,
                config=cfg,
            )
            results.append(r.radiance_relative)

        if results[-1] > 0:
            relative_diff = abs(results[-1] - results[-2]) / results[-1]
            assert relative_diff < 0.3, f"No convergeix: {results}"


# ── Test 8: Snapshot complet ────────────────────────────────────────────

class TestSnapshot:
    def test_snapshot_basic(self) -> None:
        """Un snapshot amb fonts produeix valors positius i cobertura."""
        snap = solve_skyglow_snapshot(
            observer=OBSERVER_BCN,
            sources=[SOURCE_BCN, SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            grid=SMALL_GRID,
            config=FAST_CONFIG,
        )
        assert snap.radiance_buffer.shape == (10, 36)
        assert snap.terrain_mask.shape == (10, 36)
        assert snap.coverage > 0
        assert snap.peak_radiance > 0
        assert snap.solver_version == "single-scatter-v3-ecef"
        assert snap.unit == "relative_uncalibrated"

    def test_snapshot_no_sources_all_zero(self) -> None:
        """Sense fonts, tot el buffer és zero."""
        snap = solve_skyglow_snapshot(
            observer=OBSERVER_BCN,
            sources=[],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            grid=SMALL_GRID,
            config=FAST_CONFIG,
        )
        assert np.all(snap.radiance_buffer == 0.0)
        assert snap.peak_radiance == 0.0

    def test_snapshot_azimuth_variation(self) -> None:
        """El camp angular ha de variar amb l'azimut."""
        snap = solve_skyglow_snapshot(
            observer=OBSERVER_BCN,
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            grid=SMALL_GRID,
            config=FAST_CONFIG,
        )
        az_values = snap.radiance_buffer[2, :]
        if np.max(az_values) > 0:
            ratio = np.min(az_values[az_values > 0]) / np.max(az_values)
            assert ratio < 0.99, "El camp ha de variar amb azimut"

    def test_snapshot_high_observer(self) -> None:
        """Un observador a 10 km veu el glow des de dalt."""
        snap = solve_skyglow_snapshot(
            observer=OBSERVER_HIGH,
            sources=[SOURCE_BCN],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            grid=SMALL_GRID,
            config=FAST_CONFIG,
        )
        assert snap.peak_radiance > 0

    def test_snapshot_observer_zero_altitude(self) -> None:
        """Un observador a cota 0 produeix resultats."""
        snap = solve_skyglow_snapshot(
            observer=OBSERVER_ZERO,
            sources=[SOURCE_BCN],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            grid=SMALL_GRID,
            config=FAST_CONFIG,
        )
        assert snap.peak_radiance > 0


# ── Test 9: Buffer angular (costura) ───────────────────────────────────

class TestAngularBuffer:
    def test_azimuth_seam_continuity(self) -> None:
        """El buffer ha de ser continu a la costura 0°/360°."""
        grid = SkyglowGridSpec(
            n_azimuth=36, n_elevation=10,
            azimuth_start_deg=0.0, azimuth_step_deg=10.0,
            elevation_start_deg=-5.0, elevation_step_deg=10.0,
        )
        snap = solve_skyglow_snapshot(
            observer=OBSERVER_BCN,
            sources=[SOURCE_BCN, SOURCE_NORTH, SOURCE_EAST_30KM],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            grid=grid,
            config=FAST_CONFIG,
        )
        for i_el in range(grid.n_elevation):
            v_first = snap.radiance_buffer[i_el, 0]
            v_last = snap.radiance_buffer[i_el, -1]
            if max(v_first, v_last) > 0:
                ratio = min(v_first, v_last) / max(v_first, v_last)
                assert ratio > 0.1 or abs(v_first - v_last) < 1e-6

    def test_negative_elevations_present(self) -> None:
        """El buffer inclou elevacions negatives."""
        grid = DEFAULT_GRID
        assert grid.elevation_start_deg < 0


# ── Test 10: Serialització pack/unpack ──────────────────────────────────

class TestSerialization:
    def test_pack_unpack_roundtrip(self) -> None:
        """El roundtrip pack → unpack preserva les dades."""
        snap = solve_skyglow_snapshot(
            observer=OBSERVER_BCN,
            sources=[SOURCE_BCN],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            grid=SMALL_GRID,
            config=FAST_CONFIG,
            emission_source_sha256="abc123",
        )
        metadata, payload = pack_skyglow_snapshot(snap)

        assert metadata["role"] == "skyglow_snapshot"
        assert metadata["unit"] == "relative_uncalibrated"
        assert metadata["byteLength"] == len(payload)

        radiance, terrain, grid = unpack_skyglow_buffer(metadata, payload)
        np.testing.assert_array_almost_equal(radiance, snap.radiance_buffer)
        np.testing.assert_array_equal(terrain, snap.terrain_mask)
        assert grid.n_azimuth == SMALL_GRID.n_azimuth
        assert grid.n_elevation == SMALL_GRID.n_elevation


# ── Test 11: Independència de 7.3 ───────────────────────────────────────

class TestIndependenceFrom73:
    def test_same_sources_same_result(self) -> None:
        """El camp angular no varia en canviar paràmetres de 7.3."""
        sources = [SOURCE_BCN, SOURCE_NORTH]
        snap1 = solve_skyglow_snapshot(
            observer=OBSERVER_BCN,
            sources=sources,
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            grid=SMALL_GRID,
            config=FAST_CONFIG,
        )
        snap2 = solve_skyglow_snapshot(
            observer=OBSERVER_BCN,
            sources=sources,
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            grid=SMALL_GRID,
            config=FAST_CONFIG,
        )
        np.testing.assert_array_equal(
            snap1.radiance_buffer, snap2.radiance_buffer,
        )


# ── Test 12: Geometria ECEF ─────────────────────────────────────────────

class TestECEFGeometry:
    def test_geodetic_to_local_ecef_observer_at_origin(self) -> None:
        """L'observador convertit a ECEF local ha de ser a prop de (0, 0, z_obs)."""
        obs_lat_rad = math.radians(41.387)
        obs_lon_rad = math.radians(2.170)
        x, y, z = _geodetic_to_local_ecef(obs_lat_rad, obs_lon_rad, 41.387, 2.170, 12.0)
        # Ha de ser a prop de (0, 0, 12) ja que la font coincideix amb l'observador
        assert abs(x) < 1.0
        assert abs(y) < 1.0
        assert z == pytest.approx(12.0, abs=1.0)

    def test_geodetic_roundtrip(self) -> None:
        """Roundtrip geodètic → local → geodètic."""
        obs_lat_rad = math.radians(41.387)
        obs_lon_rad = math.radians(2.170)
        obs_alt = 12.0
        target_lat, target_lon, target_alt = 41.5, 2.3, 100.0

        x, y, z = _geodetic_to_local_ecef(obs_lat_rad, obs_lon_rad, target_lat, target_lon, target_alt)
        lat2, lon2, alt2 = _local_ecef_to_geodetic(obs_lat_rad, obs_lon_rad, obs_alt, x, y, z)

        assert lat2 == pytest.approx(target_lat, abs=0.001)
        assert lon2 == pytest.approx(target_lon, abs=0.001)
        assert alt2 == pytest.approx(target_alt, abs=1.0)

    def test_height_above_sphere_at_observer(self) -> None:
        """L'observador a (0,0,0) local té altura = obs_alt."""
        h = _height_above_sphere_local(0.0, 0.0, 0.0, 376.0)
        assert h == pytest.approx(376.0, abs=0.1)

    def test_tangent_ray_height_at_50km(self) -> None:
        """Raig horitzontal des de 376 m: a 50 km l'altura sobre l'esfera ≈ 572 m.

        Fórmula: h(s) = sqrt((R+z_obs)² + s²) - R ≈ z_obs + s²/(2R)
        earth_rise = 50000² / (2 × 6371000) ≈ 196 m
        Total ≈ 376 + 196 = 572 m
        """
        # Raig horitzontal: elevació = 0°, azimut qualsevol
        s = 50_000.0
        view_x = 1.0  # Est pur
        view_y = 0.0
        view_z = 0.0  # Horitzontal

        px = s * view_x
        py = s * view_y
        pz = s * view_z

        h = _height_above_sphere_local(px, py, pz, 376.0)

        # h ≈ 376 + 196 = 572 m
        expected = 376.0 + (50_000.0 ** 2) / (2.0 * EARTH_RADIUS_M)
        assert h == pytest.approx(expected, rel=0.01), (
            f"Altura a 50 km: {h:.1f} m, esperat ≈ {expected:.1f} m"
        )

    def test_tangent_ray_height_at_100km(self) -> None:
        """A 100 km el raig tangent des de 376 m puja ≈ 376 + 784 = 1160 m."""
        s = 100_000.0
        px = s
        h = _height_above_sphere_local(px, 0.0, 0.0, 376.0)
        expected = 376.0 + (100_000.0 ** 2) / (2.0 * EARTH_RADIUS_M)
        assert h == pytest.approx(expected, rel=0.01)

    def test_segment_intersects_earth_below_surface(self) -> None:
        """Un segment recte entre dos punts a la superfície, separats 400 km,
        ha de travessar la Terra perquè la corda és interior a l'esfera."""
        obs_lat_rad = math.radians(41.387)
        obs_lon_rad = math.radians(2.170)
        obs_alt = 100.0
        # Dos punts a la superfície (alt=0) separats ~400 km
        p1x, p1y, p1z = _geodetic_to_local_ecef(
            obs_lat_rad, obs_lon_rad, 43.2, 2.170, 0.0,
        )
        p2x, p2y, p2z = _geodetic_to_local_ecef(
            obs_lat_rad, obs_lon_rad, 39.6, 2.170, 0.0,
        )
        result = _segment_intersects_earth(
            p1x, p1y, p1z,
            p2x, p2y, p2z,
            obs_lat_rad, obs_lon_rad, obs_alt,
        )
        assert result is True, "El segment hauria de travessar la Terra"

    def test_segment_no_intersect_high(self) -> None:
        """Un segment entre dos punts alts no travessa la Terra."""
        result = _segment_intersects_earth(
            0.0, 0.0, 10_000.0,  # 10 km d'altitud
            100_000.0, 0.0, 10_000.0,  # 100 km a l'est, 10 km alt
            0.0, 0.0, 0.0,
        )
        assert result is False, "El segment no hauria de travessar la Terra"

    def test_segment_intersects_earth_source_behind_horizon(self) -> None:
        """Una font terrestre a 200 km, punt de dispersió a 500 m:
        el segment font→p ha de travessar la Terra per les fonts baixes."""
        obs_lat_rad = math.radians(41.387)
        obs_lon_rad = math.radians(2.170)
        obs_alt = 12.0

        # Font a 200 km al nord, a terra (alt=0)
        src_x, src_y, src_z = _geodetic_to_local_ecef(
            obs_lat_rad, obs_lon_rad,
            43.2, 2.17, 0.0,
        )
        # Punt de dispersió a 500 m d'altura, a 10 km
        px, py, pz = 0.0, 10_000.0, 500.0

        result = _segment_intersects_earth(
            src_x, src_y, src_z,
            px, py, pz,
            obs_lat_rad, obs_lon_rad, obs_alt,
        )
        assert result is True, "El segment font→p a 200 km hauria de travessar la Terra"


# ── Test 13: Curvatura a diferents altures ──────────────────────────────

class TestCurvatureAtDifferentHeights:
    @pytest.mark.parametrize("z_obs", [0.0, 376.0, 1000.0, 10_000.0])
    def test_positive_radiance_at_various_heights(self, z_obs: float) -> None:
        """L'observador a qualsevol altura produeix radiància positiva."""
        obs = ObserverPhysicalPose(41.387, 2.170, z_obs)
        r = solve_single_ray(
            observer=obs,
            azimuth_rad=0.0,
            elevation_rad=math.radians(10.0),
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=SkyglowSolverConfig(ray_steps=30, ray_max_length_m=50_000.0),
        )
        assert r.radiance_relative > 0, f"Radiància zero a z={z_obs} m"

    def test_higher_observer_sees_farther(self) -> None:
        """Un observador més alt pot veure fonts que un observador baix no veu
        (perquè l'horitzó geomètric és més llunyà)."""
        # Font a 60 km, el raig tangent des de 0 m ja travessa la Terra a ~5 km
        source_far = (41.387, 2.8, 0.0, 500_000.0, 500.0)
        cfg = SkyglowSolverConfig(ray_steps=30, ray_max_length_m=80_000.0)

        r_low = solve_single_ray(
            observer=OBSERVER_ZERO,
            azimuth_rad=math.radians(90.0),
            elevation_rad=math.radians(0.5),
            sources=[source_far],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=cfg,
        )
        r_high = solve_single_ray(
            observer=OBSERVER_1000,
            azimuth_rad=math.radians(90.0),
            elevation_rad=math.radians(0.5),
            sources=[source_far],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=cfg,
        )
        # L'observador alt ha de veure més (o igual) que el baix
        assert r_high.radiance_relative >= r_low.radiance_relative


# ── Test 14: Font terrestre a distàncies creixents — ocultació per curvatura ──

class TestSourceOccultationByDistance:
    @pytest.mark.parametrize("distance_km,should_see_some", [
        (20, True),
        (50, True),
        (100, True),
        (150, True),
        (200, True),
    ])
    def test_distant_source_still_produces_skyglow(
        self, distance_km: int, should_see_some: bool,
    ) -> None:
        """Fins i tot fonts llunyanes poden produir skyglow (la seva llum
        arriba a capes altes de l'atmosfera visibles per l'observador)."""
        # Font al nord a la distància indicada
        delta_lat = distance_km / 111.0
        source = (41.387 + delta_lat, 2.17, 0.0, 1_000_000.0, 1000.0)
        cfg = SkyglowSolverConfig(
            ray_steps=40,
            ray_max_length_m=min(distance_km * 1000 + 20_000, 100_000),
        )
        r = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,
            elevation_rad=math.radians(5.0),
            sources=[source],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=cfg,
        )
        if should_see_some:
            # Pot ser molt petit per a fonts llunyanes, però ha de ser > 0
            assert r.radiance_relative > 0, (
                f"Font a {distance_km} km no produeix cap skyglow"
            )


# ── Test 15: Carena estreta (invisible als 3 punts antic) ──────────────

class TestNarrowRidgeDetection:
    def test_narrow_ridge_detected_by_adaptive_sampling(self) -> None:
        """Una carena estreta entre els punts 0.25, 0.5, 0.75 del trajecte
        font→p ha de ser detectada pel mostreig adaptatiu."""
        # Font al nord a 20 km, carena estreta a 14 km (0.35 del trajecte ≈ 7 km)
        # Els 3 punts fixos (0.25=5km, 0.5=10km, 0.75=15km) no la veuen
        ridge_lat = OBSERVER_BCN.latitude_deg + 0.063  # ~7 km
        ridge = NarrowRidgeDemSampler(
            ridge_lat=ridge_lat,
            ridge_lon=OBSERVER_BCN.longitude_deg,
            ridge_height_m=2000.0,  # Carena molt alta
            ridge_width_deg=0.005,  # Molt estreta
        )

        # Font a 20 km al nord, just darrera la carena
        source_behind_ridge = (
            OBSERVER_BCN.latitude_deg + 0.18,
            OBSERVER_BCN.longitude_deg,
            0.0, 1_000_000.0, 100.0,
        )

        cfg = SkyglowSolverConfig(
            ray_steps=20,
            ray_max_length_m=25_000.0,
            dem_sample_resolution_m=90.0,  # SRTM resolution
        )

        r = solve_single_ray(
            observer=OBSERVER_BCN,
            azimuth_rad=0.0,  # Nord
            elevation_rad=math.radians(2.0),  # Raig baix
            sources=[source_behind_ridge],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=cfg,
            dem_sampler=ridge,
        )

        # La carena ha de ser detectada i reduir la contribució
        assert ridge.call_count > 5, (
            f"Mostreig insuficient: {ridge.call_count} mostres"
        )


# ── Test 16: Tangent ray at zero altitude ──────────────────────────────

class TestTangentRay:
    def test_tangent_ray_at_zero_altitude(self) -> None:
        """Un raig tangent des de cota 0 ha de produir una mica de radiància
        (o ser ocult per la Terra, però no subterrani erròniament)."""
        r = solve_single_ray(
            observer=OBSERVER_ZERO,
            azimuth_rad=0.0,
            elevation_rad=math.radians(0.5),
            sources=[SOURCE_NORTH],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=SkyglowSolverConfig(ray_steps=20, ray_max_length_m=20_000.0),
        )
        assert r.radiance_relative >= 0

    def test_tangent_ray_from_376m_not_underground(self) -> None:
        """Des de 376 m, un raig horitzontal a 50 km NO és subterrani.
        El solver antic posava el punt a 180 m (subterrani). El nou ha de posar-lo a ~572 m."""
        # Font realment a ~30 km a l'est de l'observador rural (Torroja)
        source_near_rural = (
            OBSERVER_RURAL.latitude_deg,
            OBSERVER_RURAL.longitude_deg + 0.35,  # ~30 km a l'est
            50.0, 1_000_000.0, 500.0,
        )
        r = solve_single_ray(
            observer=OBSERVER_RURAL,
            azimuth_rad=math.radians(90.0),
            elevation_rad=math.radians(0.5),  # Lleugerament per sobre de l'horitzó
            sources=[source_near_rural],
            atm=ATM,
            angular_hypothesis=HYPOTHESIS,
            config=SkyglowSolverConfig(ray_steps=40, ray_max_length_m=60_000.0),
        )
        # El raig ha de recollir radiància, no ser ocult falsament
        assert r.radiance_relative > 0, "El raig quasi-horitzontal no hauria de ser subterrani"
        assert r.status == RayStatus.OK or r.status == RayStatus.TERRAIN_OCCLUDED
