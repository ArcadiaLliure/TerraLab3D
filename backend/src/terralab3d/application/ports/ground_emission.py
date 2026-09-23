"""Port de consulta del camp emissiu compartit entre física i visualització."""

from __future__ import annotations

from typing import Protocol

from terralab3d.domain.light_pollution.emission import GroundEmissionCell, AngularEmissionHypothesis


class GroundEmissionFieldPort(Protocol):
    @property
    def source_sha256(self) -> str: ...

    @property
    def emission_model_version(self) -> str: ...

    @property
    def dem_version(self) -> str: ...

    def point(self, latitude_deg: float, longitude_deg: float, *, factor: int = 1) -> GroundEmissionCell | None: ...

    def window(
        self, west_deg: float, south_deg: float, east_deg: float, north_deg: float,
        *, factor: int = 32, max_cells: int = 10_000,
    ) -> tuple[GroundEmissionCell, ...]: ...

    def radius(
        self, latitude_deg: float, longitude_deg: float, radius_m: float,
        *, factor: int = 128, max_cells: int = 10_000,
    ) -> tuple[GroundEmissionCell, ...]: ...

    def angular_hypotheses(self) -> tuple[AngularEmissionHypothesis, ...]: ...
