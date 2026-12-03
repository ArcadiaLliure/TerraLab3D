"""Coordinador de dades de cel profund."""

import asyncio
import logging
import threading
from typing import Any, Callable, Awaitable

from terralab3d.application.fixed_sky_visibility import (
    FixedSkyVisibilityQuery, FixedSkyVisibilityRequest, FixedSkyVisibilityResult,
)
from terralab3d.infrastructure.adapters.ngc_catalog.adapter import NgcCatalogAdapter

log = logging.getLogger("terralab3d.deep_sky")

ResourcePublisher = Callable[
    [str, str, dict[str, Any], bytes],
    Awaitable[None],
]

class DeepSkyCoordinator:
    """Carrega l'índex binari de catàlegs de cel profund (ex. NGC) i l'envia al frontend."""
    
    def __init__(self, adapter: NgcCatalogAdapter):
        self._adapter = adapter
        self._resource_publisher: ResourcePublisher | None = None
        self._disposed = False
        
    def set_publishers(self, resource_publisher: ResourcePublisher) -> None:
        self._resource_publisher = resource_publisher
        
    async def publish_current_state(self) -> None:
        """Carrega l'índex binari a memòria i el publica via websocket."""
        if self._disposed or not self._resource_publisher:
            return
            
        # Pot trigar una mica si és la primera vegada que es llegeix de disc,
        # ho fem asíncronament a thread per no bloquejar.
        result = await asyncio.to_thread(self._adapter.load_index)
        if not result:
            log.debug("MGP: [DeepSkyCoordinator] [Catàleg NGC no disponible (probablement no descarregat o processat)]")
            return
            
        metadata, data = result
        version = metadata["processedIndexSha256"]  # Utilitzem el hash com a versió immutable
        
        await self._resource_publisher(metadata["resourceId"], version, metadata, data)
        log.debug(
            "MGP: [DeepSkyCoordinator] [S'ha publicat l'índex NGC: %d objectes (renderitzables: %d)]", 
            metadata["recordCount"], 
            metadata["renderableCount"]
        )
        
    async def query_visibility(
        self,
        query: FixedSkyVisibilityQuery,
        request: FixedSkyVisibilityRequest,
        *,
        exhaustive: bool = False,
    ) -> FixedSkyVisibilityResult:
        """Consulta el catàleg local real sense bloquejar el bucle d'aplicació."""
        if self._disposed:
            raise RuntimeError("El coordinador de cel profund està tancat")
        cancel = threading.Event()

        def run() -> FixedSkyVisibilityResult:
            catalog = self._adapter.load_fixed_visibility_catalog()
            return query.query(catalog, request, exhaustive=exhaustive, cancel=cancel)

        try:
            return await asyncio.to_thread(run)
        except asyncio.CancelledError:
            cancel.set()
            raise

    async def shutdown(self) -> None:
        self._disposed = True
        log.debug("MGP: [DeepSkyCoordinator] [Tancat]")
