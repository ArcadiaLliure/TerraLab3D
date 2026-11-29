"""Ports d’accés a catàlegs propietat de la capa d’aplicació."""
from typing import Protocol, Any
from terralab3d.domain.deep_sky.models import DeepSkyObject
from terralab3d.domain.stars.services import StarCatalogPort as StarCatalogPort

class DeepSkyCatalogPort(Protocol):
    def load_index(self) -> tuple[dict[str, Any], bytes] | None: ...
