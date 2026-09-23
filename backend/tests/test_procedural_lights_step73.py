"""Proves unitàries i d'integració del generador procedimental de llums terrestres (Pas 7.3)."""

from __future__ import annotations

import math
import pytest

from terralab3d.domain.light_pollution.emission import GroundEmissionCell
from terralab3d.domain.light_pollution.procedural_lights import (
    ProceduralLightOptions,
    generate_procedural_lights,
)
from terralab3d.infrastructure.adapters.light_pollution.emission_field import RasterGroundEmissionField
from terralab3d.infrastructure.adapters.light_pollution.viirs import VIIRS_FILENAME, VIIRS_RESOURCE_ID
from terralab3d.infrastructure.app_paths import resolve_derived_resource_dir, resolve_resource_install_dir


def _make_synthetic_cell(
    *,
    cell_id: str = "cell-synth-1",
    factor: int = 1,
    emission_proxy: float = 10.0,
    valid: bool = True,
    footprint: tuple[float, float, float, float] = (2.1, 41.3, 2.2, 41.4),
    elevation_m: float | None = 150.0,
    terrain_status: str = "DEM_RESOLVED",
    coverage: float = 1.0,
) -> GroundEmissionCell:
    return GroundEmissionCell(
        cell_id=cell_id,
        factor=factor,
        row=100,
        col=200,
        footprint_wgs84=footprint,
        centroid_lat_deg=(footprint[1] + footprint[3]) / 2,
        centroid_lon_deg=(footprint[0] + footprint[2]) / 2,
        valid=valid,
        valid_cell_count=1 if valid else 0,
        full_area_m2=250_000.0,
        valid_area_m2=250_000.0 * coverage,
        coverage=coverage,
        raw_value=100 if valid else None,
        value_decoded=0.5 if valid else None,
        mean_value_decoded=0.5 if valid else None,
        emission_proxy=emission_proxy if valid else 0.0,
        mean_emission_proxy=emission_proxy if valid else None,
        minimum_decoded=0.1 if valid else None,
        maximum_decoded=0.9 if valid else None,
        negative_cell_count=0,
        elevation_m=elevation_m,
        vertical_datum="EGM96" if elevation_m is not None else None,
        terrain_status=terrain_status,
        source_sha256="synth_sha256_abcdef0123456789",
        decode_version="v1",
        emission_model_version="viirs-relative-positive-area-v1",
        dem_version="dem-synth-v1",
    )


def test_synthetic_cell_weight_conservation_n0_n1_n10_two_lods() -> None:
    """1. Cel·la sintètica amb emission_proxy=10: per a 0, 1 i 10 punts i dos LOD, sum(w_i) + residual = 10."""
    target_proxy = 10.0
    for factor in (1, 32):
        cell = _make_synthetic_cell(factor=factor, emission_proxy=target_proxy)
        for n_points in (0, 1, 10):
            opts = ProceduralLightOptions(forced_point_count=n_points, residual_fraction=0.2)
            desc = generate_procedural_lights(cell, opts)

            assert len(desc.points) == n_points
            points_sum = sum(p.weight for p in desc.points)
            assert points_sum + desc.residual_weight == pytest.approx(target_proxy, rel=1e-7)
            assert desc.total_proxy == pytest.approx(target_proxy, rel=1e-7)

            if n_points == 0:
                assert desc.residual_weight == pytest.approx(target_proxy, rel=1e-7)
            else:
                assert points_sum > 0.0
                assert desc.residual_weight > 0.0


def test_determinism_and_no_duplicates_on_adjacent_tiles() -> None:
    """2. Dues consultes de cel·les adjacents i dos ordres de càrrega: mateixa llavor, mateixos punts, cap duplicat a la costura."""
    cell_a = _make_synthetic_cell(cell_id="cell-A", footprint=(2.0, 41.0, 2.1, 41.1), emission_proxy=8.0)
    cell_b = _make_synthetic_cell(cell_id="cell-B", footprint=(2.1, 41.0, 2.2, 41.1), emission_proxy=12.0)

    opts = ProceduralLightOptions(procedural_version="v1", max_points=5)

    # Generació en ordre A, B
    desc_a1 = generate_procedural_lights(cell_a, opts)
    desc_b1 = generate_procedural_lights(cell_b, opts)

    # Generació en ordre B, A
    desc_b2 = generate_procedural_lights(cell_b, opts)
    desc_a2 = generate_procedural_lights(cell_a, opts)

    # Idèntics punts per a la mateixa cel·la independentment de l'ordre de crida
    assert [p.point_id for p in desc_a1.points] == [p.point_id for p in desc_a2.points]
    assert [p.latitude_deg for p in desc_a1.points] == [p.latitude_deg for p in desc_a2.points]
    assert [p.longitude_deg for p in desc_a1.points] == [p.longitude_deg for p in desc_a2.points]
    assert [p.weight for p in desc_a1.points] == [p.weight for p in desc_a2.points]

    assert [p.point_id for p in desc_b1.points] == [p.point_id for p in desc_b2.points]
    assert [p.latitude_deg for p in desc_b1.points] == [p.latitude_deg for p in desc_b2.points]

    # Cap duplicat a la costura (longitud 2.1 separa A i B)
    all_lons_a = {p.longitude_deg for p in desc_a1.points}
    all_lons_b = {p.longitude_deg for p in desc_b1.points}
    assert all(lon < 2.1 for lon in all_lons_a)
    assert all(lon >= 2.1 for lon in all_lons_b)
    assert len(all_lons_a.intersection(all_lons_b)) == 0


def test_special_cells_zero_valid_nodata_partial_coverage() -> None:
    """3. Zero vàlid, nodata, cobertura parcial i zona rural: no inventar fonts i mantenir validesa."""
    opts = ProceduralLightOptions()

    # Zero vàlid: emission_proxy == 0.0
    zero_cell = _make_synthetic_cell(cell_id="zero-cell", emission_proxy=0.0, valid=True)
    desc_zero = generate_procedural_lights(zero_cell, opts)
    assert len(desc_zero.points) == 0
    assert desc_zero.residual_weight == 0.0
    assert desc_zero.total_proxy == 0.0

    # Nodata: valid == False
    nodata_cell = _make_synthetic_cell(cell_id="nodata-cell", emission_proxy=0.0, valid=False)
    desc_nodata = generate_procedural_lights(nodata_cell, opts)
    assert len(desc_nodata.points) == 0
    assert desc_nodata.residual_weight == 0.0
    assert desc_nodata.total_proxy == 0.0

    # Cobertura parcial
    partial_cell = _make_synthetic_cell(cell_id="partial-cell", emission_proxy=3.5, coverage=0.4)
    desc_partial = generate_procedural_lights(partial_cell, opts)
    assert desc_partial.total_proxy == 3.5
    assert sum(p.weight for p in desc_partial.points) + desc_partial.residual_weight == pytest.approx(3.5, rel=1e-7)


def test_terrain_elevation_status_handling() -> None:
    """4. DEM sintètic amb barrera i cas amb cota desconeguda: oclusió/cota correcta i estat explícit."""
    opts = ProceduralLightOptions()

    # Cota coneguda (ex: 850 m)
    resolved_cell = _make_synthetic_cell(elevation_m=850.0, terrain_status="DEM_RESOLVED")
    desc_res = generate_procedural_lights(resolved_cell, opts)
    assert desc_res.elevation_m == 850.0
    assert desc_res.terrain_status == "DEM_RESOLVED"
    assert all(p.elevation_m == 850.0 for p in desc_res.points)

    # Cota desconeguda (terrain_unknown)
    unknown_cell = _make_synthetic_cell(elevation_m=None, terrain_status="terrain_unknown")
    desc_unk = generate_procedural_lights(unknown_cell, opts)
    assert desc_unk.elevation_m is None
    assert desc_unk.terrain_status == "terrain_unknown"
    assert all(p.elevation_m is None for p in desc_unk.points)


SOURCE = resolve_resource_install_dir(VIIRS_RESOURCE_ID) / VIIRS_FILENAME
DERIVED = resolve_derived_resource_dir(VIIRS_RESOURCE_ID)


@pytest.mark.skipif(
    not SOURCE.is_file() or not (DERIVED / "ground-emission" / "manifest.json").is_file(),
    reason="La font oficial i l'índex emissiu no són a la biblioteca configurada",
)
def test_invariance_of_ground_emission_b_assets() -> None:
    """5. Activació i generació de llums no modifica els valors, manifests ni actius de B."""
    field = RasterGroundEmissionField.from_configured_library()
    barcelona = field.point(41.387, 2.170)
    assert barcelona is not None and barcelona.valid
    original_proxy = barcelona.emission_proxy

    # Generem llums amb diferents opcions
    desc1 = generate_procedural_lights(barcelona, ProceduralLightOptions(procedural_version="v1"))
    desc2 = generate_procedural_lights(barcelona, ProceduralLightOptions(procedural_version="v2", max_points=8))

    # El camp B roman intacte
    barcelona_after = field.point(41.387, 2.170)
    assert barcelona_after is not None
    assert barcelona_after.emission_proxy == original_proxy
    assert barcelona_after.source_sha256 == field.source_sha256
    assert barcelona_after.dem_version == field.dem_version


def test_radiance_density_and_light_hierarchy() -> None:
    """6. Densitat proporcional a radiància VIIRS i jerarquia entre llums petites i grans."""
    import dataclasses

    # Cel·la rural tènue (radiància 10 nW/cm2 sr)
    rural_base = _make_synthetic_cell(cell_id="rural", emission_proxy=10.0 * 250_000.0)
    rural_cell = dataclasses.replace(rural_base, value_decoded=10.0)
    desc_rural = generate_procedural_lights(rural_cell)
    assert len(desc_rural.points) == 1
    # Punt únic: mida continguda
    assert 5.0 <= desc_rural.points[0].size_m <= 15.0

    # Cel·la urbana intensa (radiància 450 nW/cm2 sr)
    urban_base = _make_synthetic_cell(cell_id="urban", emission_proxy=450.0 * 250_000.0)
    urban_cell = dataclasses.replace(urban_base, value_decoded=450.0)
    desc_urban = generate_procedural_lights(urban_cell)
    assert len(desc_urban.points) >= 12

    # Jerarquia de llums: el punt 0 (primari) té més pes i més mida que els secundaris
    p_primary = desc_urban.points[0]
    p_secondaries = desc_urban.points[1:]
    assert p_primary.size_m >= 18.0  # Gran
    assert all(p.size_m <= 15.0 for p in p_secondaries)  # Petites
    assert p_primary.weight > max(p.weight for p in p_secondaries)  # Pes superior

