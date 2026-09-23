"""Comparació opcional amb la font oficial ja instal·lada, sense baixar dades."""

from __future__ import annotations

import numpy as np
import pytest
import rasterio
from pyproj import Geod
from rasterio.windows import Window, bounds

from terralab3d.infrastructure.adapters.light_pollution import RasterGroundEmissionField
from terralab3d.infrastructure.adapters.light_pollution.viirs import VIIRS_FILENAME, VIIRS_RESOURCE_ID
from terralab3d.infrastructure.app_paths import resolve_derived_resource_dir, resolve_resource_install_dir


SOURCE = resolve_resource_install_dir(VIIRS_RESOURCE_ID) / VIIRS_FILENAME
DERIVED = resolve_derived_resource_dir(VIIRS_RESOURCE_ID)
pytestmark = pytest.mark.skipif(
    not SOURCE.is_file() or not (DERIVED / "ground-emission" / "manifest.json").is_file(),
    reason="La font oficial i l'índex emissiu no són a la biblioteca configurada",
)


def test_city_town_rural_centroids_and_area_weights_match_raster() -> None:
    field = RasterGroundEmissionField.from_configured_library()
    geod = Geod(ellps="WGS84")
    places = {
        "Barcelona": (41.387, 2.170),
        "Vic": (41.930, 2.255),
        "Montseny": (41.780, 2.360),
    }
    patch_proxy: dict[str, float] = {}
    with rasterio.open(SOURCE) as dataset:
        for name, (latitude, longitude) in places.items():
            row, col = dataset.index(longitude, latitude)
            original = dataset.read(1, window=Window(col, row, 1, 1), masked=True)
            cell = field.point(latitude, longitude)
            assert cell is not None and cell.valid
            assert cell.raw_value == int(original[0, 0])
            assert cell.footprint_wgs84[0] <= longitude <= cell.footprint_wgs84[2]
            area, _ = geod.polygon_area_perimeter(
                [cell.footprint_wgs84[0], cell.footprint_wgs84[2], cell.footprint_wgs84[2], cell.footprint_wgs84[0]],
                [cell.footprint_wgs84[3], cell.footprint_wgs84[3], cell.footprint_wgs84[1], cell.footprint_wgs84[1]],
            )
            assert cell.emission_proxy == pytest.approx(max(float(original[0, 0]) * dataset.scales[0], 0) * abs(area))
            window = Window(col - 2, row - 2, 5, 5)
            west, south, east, north = bounds(window, dataset.transform)
            cells = field.window(west, south, east, north, factor=1, max_cells=25)
            assert len(cells) == 25
            patch = dataset.read(1, window=window, masked=True)
            expected = 0.0
            for offset_row in range(5):
                pixel_row = row - 2 + offset_row
                north_row = dataset.transform.f + pixel_row * dataset.transform.e
                south_row = north_row + dataset.transform.e
                row_area, _ = geod.polygon_area_perimeter(
                    [west, west + dataset.transform.a, west + dataset.transform.a, west],
                    [north_row, north_row, south_row, south_row],
                )
                values = np.ma.filled(patch[offset_row].astype(np.float64), 0)
                expected += float(np.maximum(values * dataset.scales[0], 0).sum()) * abs(row_area)
            patch_proxy[name] = sum(item.emission_proxy for item in cells)
            assert patch_proxy[name] == pytest.approx(expected, rel=1e-11)
    assert patch_proxy["Barcelona"] > patch_proxy["Vic"] > patch_proxy["Montseny"]
