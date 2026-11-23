"""Consulta local del derivat OpenGeoHub homologat als passos 7.1-A/B."""

import logging
from collections.abc import Callable
from dataclasses import replace
from functools import lru_cache
from pathlib import Path

from pyproj import Geod

from terralab3d.domain.identifiers import ResourceId, VariantId
from terralab3d.domain.light_pollution.calculations import sqm_to_bortle, sqm_to_naked_eye_limit
from terralab3d.domain.light_pollution.models import LightPollutionEstimate
from terralab3d.domain.light_pollution.viirs_index import (
    CALIBRATION_ID, SAMPLING_FACTOR, SUPPORT_M, VISUAL_MODEL_VERSION,
    artificial_to_natural_ratio, has_xocl_support, spatial_emission_index, zenith_sqm_from_ratio,
)
from terralab3d.domain.resources.models import ResourceInstallState
from terralab3d.infrastructure.resources.installation_repository import ResourceInstallationRepository

from .emission_field import RasterGroundEmissionField
from .viirs import VIIRS_RESOURCE_ID, VIIRS_VARIANT_ID

PRODUCT = "OpenGeoHub VIIRS VNL v0.4 · 2024"
SOURCE_SHA256 = "e6edde68952052f8c53050e2ce7082bab08ddd0e15a696f999215e2d57194c53"
log = logging.getLogger(__name__)


class ViirsContrastEstimator:
    """Reté un sol camp verificat i una memòria cau acotada per camp i posició."""

    def __init__(self, repository: ResourceInstallationRepository) -> None:
        self._repository = repository
        self._field: RasterGroundEmissionField | None = None
        self._fingerprint: tuple[tuple[Path, int, int], ...] | None = None
        self._geod = Geod(ellps="WGS84")
        self._cached_estimate = lru_cache(maxsize=64)(self._estimate)

    def invalidate(self) -> None:
        self._cached_estimate.cache_clear()
        self._field = None
        self._fingerprint = None

    def estimate(
        self, latitude_deg: float, longitude_deg: float, *, cancelled: Callable[[], bool],
    ) -> LightPollutionEstimate:
        try:
            resource_id = ResourceId(VIIRS_RESOURCE_ID)
            variant_id = VariantId(VIIRS_VARIANT_ID)
            state = self._repository.get_resource_state(resource_id, variant_id)
            if state is None or state.get("status") == ResourceInstallState.NOT_INSTALLED.value:
                self.invalidate()
                return LightPollutionEstimate(cause="not_installed")
            if state.get("status") != ResourceInstallState.READY.value:
                self.invalidate()
                cause = "invalid_resource" if state.get("status") == ResourceInstallState.ERROR.value else "resource_not_ready"
                return LightPollutionEstimate(cause=cause)
            manifest = self._repository.resolve_render_asset(resource_id, variant_id)
            if manifest is None or manifest.name != "manifest.json":
                raise ValueError("Manifest VIIRS absent o invàlid")
            source = Path(state["resolvedPath"]).resolve(strict=True)
            if source != RasterGroundEmissionField.configured_source_path().resolve(strict=True):
                raise ValueError("La font VIIRS no correspon a la biblioteca configurada")
            paths = (source, manifest, manifest.parent / "ground-emission" / "manifest.json")
            fingerprint = tuple(
                (path, stat.st_size, stat.st_mtime_ns) for path in paths for stat in (path.stat(),)
            )
            if fingerprint != self._fingerprint:
                self.invalidate()
            if cancelled():
                return LightPollutionEstimate(cause="cancelled")
            if self._field is None:
                field = RasterGroundEmissionField(*paths)
                if field.source_sha256 != SOURCE_SHA256:
                    return LightPollutionEstimate(cause="unsupported_variant")
                self._field = field
                self._fingerprint = fingerprint
            if cancelled():
                return LightPollutionEstimate(cause="cancelled")
            return self._cached_estimate(latitude_deg, (longitude_deg + 180.0) % 360.0 - 180.0)
        except (KeyError, OSError, TypeError, ValueError) as exc:
            self.invalidate()
            log.warning("Error de lectura del camp VIIRS: %s", exc)
            return LightPollutionEstimate(cause="invalid_resource")

    def _estimate(self, lat: float, lon: float) -> LightPollutionEstimate:
        field = self._field
        assert field is not None
        provenance = LightPollutionEstimate(
            product=PRODUCT, source_sha256=field.source_sha256, model_version=VISUAL_MODEL_VERSION,
        )
        point = field.point(lat, lon)
        if point is None:
            return replace(provenance, cause="out_of_coverage")
        if not point.valid:
            return replace(provenance, cause="nodata")
        if not field.covers_latitude_radius(lat, lon, SUPPORT_M):
            return replace(provenance, cause="out_of_coverage")

        # Una finestra del mateix radi abasta més columnes a les latituds altes.
        cells = field.radius(lat, lon, SUPPORT_M, factor=SAMPLING_FACTOR, max_cells=450_000)
        if not cells:
            return replace(provenance, cause="insufficient_coverage")
        _, _, distances = self._geod.inv(
            [lon] * len(cells), [lat] * len(cells),
            [cell.centroid_lon_deg for cell in cells],
            [cell.centroid_lat_deg for cell in cells],
        )
        index, coverage = spatial_emission_index(
            (distance, cell.emission_proxy, cell.valid_area_m2, cell.full_area_m2)
            for distance, cell in zip(distances, cells, strict=True)
        )
        if coverage < 1.0 - 1e-6:
            return replace(provenance, cause="insufficient_coverage", sampled_coverage=coverage)
        ratio = artificial_to_natural_ratio(index)
        sqm = zenith_sqm_from_ratio(ratio)
        supported = has_xocl_support(lat, lon, index)
        return replace(
            provenance, cause=None, relative_index=index, sampled_coverage=coverage,
            sqm_zenith=sqm, calibration_id=CALIBRATION_ID, empirical_support=supported,
            heuristic=not supported, bortle_equivalent=sqm_to_bortle(sqm),
            zenith_magnitude_limit_v=sqm_to_naked_eye_limit(sqm),
            artificial_brightness_normalized=ratio / (ratio + 4.0),
        )
