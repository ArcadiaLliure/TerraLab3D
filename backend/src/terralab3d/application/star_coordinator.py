"""Coordinador d'estrelles per a TerraLab3D.

Orquestra:
- Selecció de SIMBAD, Gaia o el catàleg combinat
- Construcció de buffers binaris GPU-ready
- Publicació de recursos via bridge
- Transformació equatorial→ENU
- Càrrega progressiva sense fer desaparèixer el general
- Cancel·lació de queries obsoletes

Regla central:
  les estrelles són recursos celestes persistents;
  el temps modifica una transformació;
  la càmera visual modifica la vista;
  la translació local no modifica la ciència;
  el catàleg no torna a viatjar.
"""

from __future__ import annotations

import asyncio
import uuid
from terralab3d.domain.stars.reconciliation import ARCSEC, directions, reconcile, ResidentCatalog
from scipy.spatial import cKDTree
from terralab3d.domain.stars.photometry import visual_values
from terralab3d.domain.stars.stellar_color import COLOR_MODEL_ID
from terralab3d.domain.stars.catalog_selection import CATALOG_MODES, select_catalog_mode
import hashlib
import logging
import time
from typing import Any, Callable, Awaitable

import numpy as np

from terralab3d.domain.stars.models import (
    CelestialFrameTransform,
    GaiaAvailability,
    StarBatch,
    StarCatalogStatus,
    StarResourceDescriptor,
    StarResourceRole,
)
from terralab3d.domain.stars.calculations import (
    compute_celestial_transform_matrix,
    ra_dec_to_unit_vectors,
)
from terralab3d.infrastructure.adapters.star_catalog_adapter import (
    FallbackStarCatalogAdapter,
    GaiaStarCatalogAdapter,
)

# Import condicional per evitar circular — el resolver s'injecta via set_pick_resolver
from typing import TYPE_CHECKING
if TYPE_CHECKING:
    from terralab3d.application.star_pick_resolver import StarPickResolver

log = logging.getLogger("terralab3d.stars")

# Tipus de callback per publicar recursos
ResourcePublisher = Callable[
    [str, str, dict[str, Any], bytes],
    Awaitable[None],
]
StatusPublisher = Callable[[dict[str, Any]], Awaitable[None]]
TransformPublisher = Callable[[dict[str, Any]], Awaitable[None]]


class StarCoordinator:
    """Coordinador de dades estel·lars per a TerraLab3D.

    Gestiona:
    - Selecció autoritativa del catàleg i reconciliació del mode combinat
    - Conversió a buffers GPU binaris (una vegada per versió)
    - Publicació incremental sense fer desaparèixer recursos
    - Transformació equatorial→ENU
    """

    def __init__(
        self,
        gaia_path: str | None = None,
        *, catalog_mode: str | None = None,
    ) -> None:
        if catalog_mode is not None and catalog_mode not in CATALOG_MODES:
            raise ValueError("Mode de catàleg estel·lar desconegut")
        self._gaia_path = gaia_path
        self._adapter = FallbackStarCatalogAdapter()
        self._preferred_mode = catalog_mode
        self._catalog_mode = None
        self._available_catalogs = {"simbad": False, "gaia": False}
        self._gaia_availability = GaiaAvailability.NOT_CONFIGURED
        self._simbad_magnitude_limit = 0.0
        self._selection_error = None
        self._gaia_library = {}
        self._simbad_has_deep = False
        self._resident_magnitude_limit = None
        self._resource_publisher: ResourcePublisher | None = None
        self._status_publisher: StatusPublisher | None = None
        self._transform_publisher: TransformPublisher | None = None

        # Recursos registrats
        self._resources: dict[str, StarResourceDescriptor] = {}
        self._resource_version: int = 0

        # Batches retinguts per al picking O(1) (Pas 6)
        self._batches: dict[str, StarBatch] = {}
        self._pick_resolver: StarPickResolver | None = None

        # Estat
        self._general_star_count = 0
        self._fallback_star_count = 0
        self._deep_resident_count = 0
        self._effective_source = "none"
        self._transform_generation = 0
        self._last_lat_deg: float | None = None
        self._last_lst_deg: float | None = None
        self._active_deep_query_revision = 0
        self._view_deep_revisions: dict[str,int] = {}

        self._identity_index: dict[str, int] = {}
        self._resident: ResidentCatalog | None = None
        self._reload_revision = 0
        self._session_id = uuid.uuid4().hex[:12]
        self._wire: dict[str, tuple] = {}
        self._started = False
        self._disposed = False

    def set_publishers(
        self,
        resource_publisher: ResourcePublisher,
        status_publisher: StatusPublisher,
        transform_publisher: TransformPublisher,
    ) -> None:
        """Configura els publishers per publicar recursos, estat i transforms."""
        self._resource_publisher = resource_publisher
        self._status_publisher = status_publisher
        self._transform_publisher = transform_publisher

    def set_pick_resolver(self, resolver: StarPickResolver) -> None:
        """Connecta el resolutor de picks (Pas 6)."""
        self._pick_resolver = resolver

    async def start(self) -> None:
        """Carrega les fonts locals disponibles i publica el catàleg resident."""
        if self._started or self._disposed:
            return
        self._started = True

        await self.refresh_catalog()

    async def publish_current_state(self) -> None:
        if self._resource_publisher and not self._disposed:
            for packet in list(self._wire.values()):
                await self._resource_publisher(*packet)
        await self._publish_status()

    def _forget(self, resource_id):
        self._wire.pop(resource_id, None)
        self._resources.pop(resource_id, None)
        self._batches.pop(resource_id, None)
        if self._pick_resolver:
            self._pick_resolver.unregister(resource_id)

    async def refresh_catalog(self):
        self._reload_revision += 1
        revision = self._reload_revision
        preferred = self._preferred_mode
        if preferred is None:
            self._selection_error = None

        def prepare():
            adapter = GaiaStarCatalogAdapter(self._gaia_path)
            base = adapter.load_general_catalog()
            rows = FallbackStarCatalogAdapter.load_simbad()
            available = {"simbad": bool(rows), "gaia": base is not None and len(base)>0}
            availability = adapter.get_availability()
            limit = FallbackStarCatalogAdapter().magnitude_limit if rows else 0.0
            from terralab3d.infrastructure.adapters.gaia_library import library_summary
            from terralab3d.infrastructure.adapters.simbad_store import summary
            library = library_summary(adapter._gaia_dir) if available["gaia"] and adapter._gaia_dir else {}
            simbad_state = summary() or {}
            has_deep = simbad_state.get("starCount",len(rows)) > len(rows)
            mode = select_catalog_mode(preferred, **available)
            if mode not in ("gaia", "combined"):
                adapter.close()
                adapter = FallbackStarCatalogAdapter()
            return adapter, reconcile(base if mode in ("gaia","combined") else None,
                                      rows if mode in ("simbad","combined") else []), available, mode, availability, limit, library, has_deep

        adapter, resident, available, mode, availability, limit, library, has_deep = await asyncio.to_thread(prepare)
        if self._disposed or revision != self._reload_revision:
            adapter.close()
            return
        self.cancel_deep_catalog(0)
        for key in list(self._resources):
            if key.startswith('stars:deep:camera'):self._forget(key)
        self._deep_resident_count = 0
        self._adapter.close()
        self._adapter = adapter
        self._resident = resident
        self._available_catalogs = available
        self._catalog_mode = mode
        self._gaia_availability = availability
        self._simbad_magnitude_limit = limit
        self._gaia_library = library or {}
        self._simbad_has_deep = has_deep
        if preferred is not None and mode != preferred:
            self._preferred_mode = None
            self._selection_error = "El catàleg seleccionat ja no està disponible; s'ha activat el catàleg local disponible."
        batch = resident.batch
        self._resident_magnitude_limit = float(np.max(batch.mag)) if batch is not None and len(batch) else None
        self._identity_index = {batch.identity(i):i for i in range(len(batch))} if batch else {}
        if batch is not None:
            for index, source_id in enumerate(batch.source_id):
                if source_id > 0:
                    self._identity_index[f"{batch.namespace}:{int(source_id)}"] = index
        with_gaia = resident.counts["gaia"] > 0
        with_simbad = bool(batch and batch.simbad)
        self._effective_source = ("simbad+gaia" if with_simbad else "gaia") if with_gaia else ("simbad" if with_simbad else "none")
        self._general_star_count = len(batch) if batch is not None and with_gaia else 0
        self._fallback_star_count = len(batch) if batch is not None and not with_gaia else 0
        if batch is None:
            self._forget("stars:general")
        else:
            await self._build_and_publish_resource("stars:general", StarResourceRole.GENERAL, batch)
        await self._publish_status()

    async def set_catalog_mode(self, mode):
        available = {**self._available_catalogs, "combined": all(self._available_catalogs.values())}
        if not isinstance(mode,str) or mode not in CATALOG_MODES or not available[mode]:
            self._selection_error = "Catàleg no disponible. Baixeu-lo abans de seleccionar-lo."
            await self._publish_status()
            return False
        self._preferred_mode = mode
        self._selection_error = None
        if mode == self._catalog_mode:
            # Tornar al mode vigent també invalida un altre canvi encara en curs.
            self._reload_revision += 1
            await self._publish_status()
        else:
            await self.refresh_catalog()
        return True

    @property
    def catalog_version(self):
        return self._resources.get("stars:general")

    @property
    def catalog_magnitude_limit(self):
        limits = []
        if self._catalog_mode in ("simbad","combined"):
            limits.append(self._simbad_magnitude_limit)
        if self._catalog_mode in ("gaia","combined"):
            limits.append(self._gaia_library.get("magnitudeLimit") or self._resident_magnitude_limit or 0)
        return max(limits,default=0)

    def resolve_identity(self, identity):
        from terralab3d.domain.stars.star_pick_models import StarPickRequest
        if identity.startswith("Gaia DR3 "):
            identity = "gaia-dr3:" + identity[9:].strip()
        index = self._identity_index.get(identity)
        if index is None or not self._pick_resolver or not self.catalog_version:
            return None
        request = StarPickRequest("search", 0, "stars:general", self.catalog_version.version, index, "select")
        return self._pick_resolver.resolve(request).resolved

    def search_stars(self, iau):
        """Uneix la nomenclatura verificada a les identitats residents per àlies unívocs."""
        batch = self._batches.get("stars:general")
        named = []
        identities = {}
        if batch is not None:
            for index,row in batch.simbad.items():
                aliases = [a.removeprefix("NAME ") for a in row["aliases"]]
                names = [a[5:] for a in row["aliases"] if a.startswith("NAME ")]
                item = {"name": min(names,key=len) if names else row["main_id"], "aliases":aliases,
                        "source_id":batch.identity(index), "ra":batch.ra[index], "dec":batch.dec[index],
                        "resource_id":"sky.stars.simbad"}
                named.append(item)
                for alias in aliases:
                    if alias in identities and identities[alias] is not item:
                        identities[alias] = None
                    else:
                        identities[alias] = item
        # La referència IAU i SIMBAD publiquen coordenades J2000. Un àlies pot
        # descriure el sistema sencer mentre el nom IAU pertany a un component.
        by_identity = {item["source_id"]: index for item, index in zip(named, batch.simbad)} if batch else {}
        gaia_tree = cKDTree(directions(batch.ra, batch.dec)) if batch is not None and not batch.simbad else None
        for star in iau:
            position = directions([star["ra"]], [star["dec"]])[0]
            candidates = {id(item): item for alias in [star["name"], *star["aliases"]]
                          if (item := identities.get(alias)) is not None}
            verified = []
            for item in candidates.values():
                row = batch.simbad[by_identity[item["source_id"]]]
                if np.linalg.norm(directions([row["ra"]], [row["dec"]])[0] - position) <= 12 * ARCSEC:
                    verified.append(item)
            if len(verified) == 1:
                item = verified[0]
                item["name"] = star["name"]
                item["aliases"] = list(dict.fromkeys([*item["aliases"], *star["aliases"]]))
            elif gaia_tree is not None and len(near := gaia_tree.query_ball_point(position, ARCSEC)) == 1:
                index = near[0]
                named.append(dict(star, source_id=batch.identity(index), ra=batch.ra[index], dec=batch.dec[index]))
            else:
                named.append(star)
        return named

    async def update_celestial_transform(
        self,
        latitude_deg: float,
        lst_deg: float,
        *,
        force_publish: bool = False,
        transition_ms: float = 1000.0,
    ) -> bool:
        """Actualitza la transformació equatorial→ENU.

        Es crida quan canvia LST o latitud. NO per frame visual.
        NO toca buffers estel·lars.

        ``force_publish`` torna a enviar el darrer marc a un frontend nou sense
        crear una generació científica falsa. Això evita que una reconnexió
        mostri cap capa celeste amb la matriu identitat.
        """
        payload = self.prepare_celestial_transform(
            latitude_deg, lst_deg, force_publish=force_publish, transition_ms=transition_ms,
        )
        if payload is None:
            return False
        if self._transform_publisher:
            await self._transform_publisher({"type": "celestial_frame_transform", **payload})
        return True

    def prepare_celestial_transform(
        self, latitude_deg: float, lst_deg: float, *, force_publish: bool = False,
        transition_ms: float = 1000.0,
    ) -> dict | None:
        """Prepara el mateix marc, també per lliurar-lo amb la resta del cel."""
        if self._disposed:
            return None

        changed = not (
            self._last_lat_deg is not None
            and self._last_lst_deg is not None
            and abs(latitude_deg - self._last_lat_deg) < 1e-6
            and abs(lst_deg - self._last_lst_deg) < 1e-4
        )
        if not changed and not force_publish:
            return None

        if changed:
            self._last_lat_deg = latitude_deg
            self._last_lst_deg = lst_deg
            self._transform_generation += 1

        matrix = compute_celestial_transform_matrix(latitude_deg, lst_deg)
        transform = CelestialFrameTransform(
            generation=self._transform_generation,
            matrix_3x3=matrix,
        )

        return {
            "generation": transform.generation,
            "matrix3x3": list(transform.matrix_3x3),
            "transitionMs": max(0.0, float(transition_ms)),
        }

    def get_status(self) -> StarCatalogStatus:
        """Retorna l'estat actual del catàleg."""
        return StarCatalogStatus(
            gaia_availability=self._gaia_availability,
            effective_source=self._effective_source,
            general_star_count=self._general_star_count,
            fallback_star_count=self._fallback_star_count,
            deep_resident_count=self._deep_resident_count,
        )

    async def shutdown(self) -> None:
        """Tanca l'adaptador i allibera recursos."""
        if self._disposed:
            return
        self._disposed = True
        self._adapter.close()
        self._resident = None
        self._wire.clear()
        self._resources.clear()
        self._batches.clear()
        if self._pick_resolver:
            self._pick_resolver.shutdown()
        log.debug("MGP: [StarCoordinator] [shutdown] [Coordinador tancat]")

    def cancel_deep_catalog(self, deep_query_revision: int, view_id: str | None = None) -> None:
        """Invalida la consulta profunda vigent sense considerar-ho un error."""
        if view_id:
            self._view_deep_revisions[view_id]=max(self._view_deep_revisions.get(view_id,0)+1,int(deep_query_revision))
        else:
            self._active_deep_query_revision=max(self._active_deep_query_revision+1,int(deep_query_revision))
            if view_id is None:
                for owner in list(self._view_deep_revisions):
                    self._view_deep_revisions[owner]+=1

    def release_view(self,view_id:str) -> None:
        self._view_deep_revisions.pop(view_id,None)
        self._forget(f'stars:deep:camera:{view_id}')
        self._deep_resident_count=sum(len(batch) for key,batch in self._batches.items() if key.startswith('stars:deep:camera'))

    @property
    def view_deep_counts(self) -> dict[str,int]:
        """Recompte local per al destinatari de cada estat de catàleg."""
        prefix='stars:deep:camera:'
        return {key[len(prefix):]:len(batch) for key,batch in self._batches.items() if key.startswith(prefix)}

    async def request_deep_catalog(
        self,
        *,
        deep_query_revision: int,
        ra_deg: float,
        dec_deg: float,
        radius_deg: float,
        photometric_limit: float,
        resident_magnitude_limit: float | None = None,
        maximum_stars: int = 250_000,
        view_id: str = '',
    ) -> dict[str, Any]:
        """Publica el top-N global d'un con local, amb cancel·lació entre lots."""
        revision = int(deep_query_revision)
        if view_id:self._view_deep_revisions[view_id]=revision
        else:self._active_deep_query_revision=revision
        resource_id=f'stars:deep:camera:{view_id}' if view_id else 'stars:deep:camera'
        def current():
            return not self._disposed and revision==(self._view_deep_revisions.get(view_id) if view_id else self._active_deep_query_revision)
        if not isinstance(self._adapter, GaiaStarCatalogAdapter) and not self._simbad_has_deep:
            return {
                "state": "unavailable", "deepQueryRevision": revision,
                "selectedStarCount": 0, "truncated": False,
                "message": f"Totes les fonts SIMBAD locals ja són al recurs general (fins a V ≤ {self._adapter.magnitude_limit:g}).",
            }
        if not all(np.isfinite(value) for value in (ra_deg, dec_deg, radius_deg, photometric_limit)):
            raise ValueError("La consulta estel·lar requereix coordenades i límits finits")
        if not 0 < radius_deg <= 180:
            self._forget(resource_id)
            self._deep_resident_count=sum(len(batch) for key,batch in self._batches.items() if key.startswith('stars:deep:camera'))
            await self._publish_status()
            return {
                "state": "idle", "deepQueryRevision": revision,
                "selectedStarCount": 0, "truncated": False, "message": None,
            }

        started = time.perf_counter()
        iterator = self._adapter.query_cone(
            float(ra_deg), float(dec_deg), float(radius_deg), float(photometric_limit),
        )
        sentinel = object()
        selected: StarBatch | None = None
        seen: set[object] = set()
        seen_gaia_ids = np.empty(0, dtype=np.int64)
        candidate_count = 0
        eff_resident_limit = -np.inf if self._resident or resident_magnitude_limit is None else float(resident_magnitude_limit)
        running_limit = float(photometric_limit)
        chunk_threshold = max(50_000, min(200_000, maximum_stars))
        pending_batches: list[StarBatch] = []
        pending_rows = 0

        def _flush_pending(cur_selected: StarBatch | None, cur_limit: float) -> tuple[StarBatch | None, float, int]:
            nonlocal seen, seen_gaia_ids, pending_batches, pending_rows
            if not pending_batches:
                return cur_selected, cur_limit, 0
            combined = pending_batches[0] if len(pending_batches) == 1 else _concat_batches(pending_batches)
            pending_batches = []
            pending_rows = 0
            if cur_limit < photometric_limit:
                m_mask = (combined.mag > eff_resident_limit) & (combined.mag <= cur_limit)
                dropped = int(len(combined) - np.count_nonzero(m_mask))
                if dropped == len(combined):
                    return cur_selected, cur_limit, dropped
                if dropped > 0:
                    combined = _slice_batch(combined, np.flatnonzero(m_mask))
            else:
                dropped = 0
            if self._resident is not None:
                overlap_mask = self._resident.deep_overlap(combined)
                if np.any(overlap_mask):
                    combined = _slice_batch(combined, np.flatnonzero(~overlap_mask))
            if len(combined) == 0:
                return cur_selected, cur_limit, dropped
            if not combined.simbad and not combined.source_namespaces and bool(np.all(combined.source_id > 0)) and not seen:
                filtered = _filter_deep_gaia_fast(combined, eff_resident_limit, cur_limit, seen_gaia_ids)
            else:
                filtered, keys = _filter_deep_batch(combined, eff_resident_limit, cur_limit, seen)
                seen.update(keys)
            added = len(filtered) + dropped
            if len(filtered) == 0:
                return cur_selected, cur_limit, added
            nxt = _merge_brightest(cur_selected, filtered, maximum_stars)
            if len(nxt) >= maximum_stars:
                cur_limit = min(cur_limit, float(np.max(nxt.mag)))
            if not nxt.simbad and not nxt.source_namespaces and bool(np.all(nxt.source_id > 0)):
                seen_gaia_ids = np.unique(nxt.source_id)
                seen.clear()
            else:
                seen = _batch_identity_keys(nxt)
                seen_gaia_ids = np.empty(0, dtype=np.int64)
            return nxt, cur_limit, added

        while True:
            batch = await asyncio.to_thread(next, iterator, sentinel)
            if batch is sentinel:
                break
            if not current():
                return {
                    "state": "cancelled", "deepQueryRevision": revision,
                    "selectedStarCount": 0, "truncated": False, "message": None,
                }
            assert isinstance(batch, StarBatch)
            mag = batch.mag
            budget_mask = (mag > eff_resident_limit) & (mag <= photometric_limit)
            if running_limit < photometric_limit:
                within_mask = budget_mask & (mag <= running_limit)
                candidate_count += int(np.count_nonzero(budget_mask & ~within_mask))
                if not np.any(within_mask):
                    continue
                batch = _slice_batch(batch, np.flatnonzero(within_mask))
            elif not np.any(budget_mask):
                continue
            elif not np.all(budget_mask):
                batch = _slice_batch(batch, np.flatnonzero(budget_mask))
            pending_batches.append(batch)
            pending_rows += len(batch)
            if pending_rows >= chunk_threshold:
                selected, running_limit, added_c = _flush_pending(selected, running_limit)
                candidate_count += added_c

        if not current():
            return {
                "state": "cancelled", "deepQueryRevision": revision,
                "selectedStarCount": 0, "truncated": False, "message": None,
            }
        selected, running_limit, added_c = _flush_pending(selected, running_limit)
        candidate_count += added_c

        was_truncated = candidate_count > maximum_stars
        if self._catalog_mode == "combined" and self._simbad_has_deep:
            from terralab3d.infrastructure.adapters.simbad_store import cone_records
            resident_keys = {row["key"] for row in self._resident.batch.simbad.values()} if self._resident and self._resident.batch else set()
            def supplement():
                records = []
                for row in cone_records(ra_deg,dec_deg,radius_deg,photometric_limit):
                    if not current():
                        break
                    if row["key"] not in resident_keys:
                        records.append(row)
                        if len(records) > maximum_stars:
                            break
                return records
            records = await asyncio.to_thread(supplement)
            was_truncated |= len(records) > maximum_stars
            candidate_count += len(records)
            if records:
                selected = await asyncio.to_thread(lambda: reconcile(selected,records).batch)
                if selected is not None:
                    if self._resident is not None:
                        selected = _slice_batch(selected,np.flatnonzero(~self._resident.deep_overlap(selected)))
                    was_truncated |= len(selected) > maximum_stars
                    selected = _merge_brightest(None,selected,maximum_stars)
        if not current():
            return {
                "state": "cancelled", "deepQueryRevision": revision,
                "selectedStarCount": 0, "truncated": False, "message": None,
            }
        if selected is None or len(selected) == 0:
            self._forget(resource_id)
            self._deep_resident_count=sum(len(batch) for key,batch in self._batches.items() if key.startswith('stars:deep:camera'))
            await self._publish_status()
            return {
                "state": "ready", "deepQueryRevision": revision,
                "selectedStarCount": 0, "truncated": False, "message": None,
            }
        await self._build_and_publish_resource(
            resource_id=resource_id,
            role=StarResourceRole.DEEP_TILE,
            batch=selected,
            extra_metadata={"deepQueryRevision": revision,**({'viewId':view_id} if view_id else {})},
        )
        self._deep_resident_count=sum(len(batch) for key,batch in self._batches.items() if key.startswith('stars:deep:camera'))
        await self._publish_status()
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        log.info(
            "MGP: [StarCoordinator] [deep_ready] [revision=%d candidates=%d selected=%d bytes=%d elapsedMs=%.1f]",
            revision, candidate_count, len(selected), selected.nbytes, elapsed_ms,
        )
        return {
            "state": "ready", "deepQueryRevision": revision,
            "selectedStarCount": len(selected),
            "truncated": was_truncated,
            "message": f"Pressupost del camp: {len(selected):,} de {candidate_count:,} candidates. Reduïu el camp per consultar-ne més." if was_truncated else None,
        }

    # ─── Private ──────────────────────────────────────────────────────

    async def _build_and_publish_resource(
        self,
        resource_id: str,
        role: StarResourceRole,
        batch: StarBatch,
        extra_metadata: dict[str, Any] | None = None,
    ) -> None:
        """Construeix buffers GPU i publica via bridge.

        Conversions (UNA VEGADA per versió de recurs):
        - RA/Dec → vectors unitaris equatorials xyz float32[N,3]
        - BP-RP → RGB uint8[N,3]
        - mag → float32[N]
        - catalogIndex → uint32[N]
        """
        n = len(batch)
        if n == 0:
            return

        # 1. Posicions: vectors unitaris equatorials
        positions = ra_dec_to_unit_vectors(batch.ra, batch.dec)  # [N,3] float32

        # 2. Magnituds
        magnitudes = np.asarray(batch.mag, dtype=np.float32)  # [N] float32

        # 3. Colors: BP-RP → RGB uint8
        visual, colors = visual_values(batch)  # [N,3] uint8

        # 4. Catalog indices (GPU-side ID, uint32)
        catalog_indices = np.arange(n, dtype=np.uint32)  # [N] uint32

        # Construir buffer binari concatenat:
        # [positions_f32 | magnitudes_f32 | colors_u8 | padding | indices_u32 | visual_f32?]
        pos_bytes = positions.tobytes()       # N*12 bytes
        mag_bytes = magnitudes.tobytes()      # N*4 bytes
        col_bytes = colors.tobytes()          # N*3 bytes
        
        # PADDING per colors (ha de ser múltiple de 4 bytes)
        padding_len = (4 - (len(col_bytes) % 4)) % 4
        padding_bytes = b'\x00' * padding_len

        idx_bytes = catalog_indices.tobytes() # N*4 bytes

        visual_bytes = visual.tobytes() if visual is not None else b""
        buffer = pos_bytes + mag_bytes + col_bytes + padding_bytes + idx_bytes + visual_bytes
        total_bytes = len(buffer)

        # Hash del contingut
        content_hash = hashlib.sha256(buffer).hexdigest()[:16]

        # Versionar
        self._resource_version += 1
        version = f"{self._session_id}-{self._resource_version}"

        descriptor = StarResourceDescriptor(
            resource_id=resource_id,
            version=version,
            owner="star_coordinator",
            star_count=n,
            byte_length=total_bytes,
            role=role,
            content_hash=content_hash,
        )
        self._resources[resource_id] = descriptor

        # Retenir batch per al picking (Pas 6)
        self._batches[resource_id] = batch
        if self._pick_resolver:
            self._pick_resolver.register(
                resource_id=resource_id,
                version=version,
                role=role.value,
                batch=batch,
            )

        # Publicar
        if self._resource_publisher:
            idx_offset = len(pos_bytes) + len(mag_bytes) + len(col_bytes) + padding_len
            metadata = {
                "type": "star_resource",
                "resourceId": resource_id,
                "version": version,
                "role": role.value,
                "starCount": n,
                "byteLength": total_bytes,
                "contentHash": content_hash,
                "colorModelId": COLOR_MODEL_ID,
                "bufferLayout": {
                    "positions": {"offset": 0, "length": len(pos_bytes), "dtype": "float32", "components": 3},
                    "magnitudes": {"offset": len(pos_bytes), "length": len(mag_bytes), "dtype": "float32", "components": 1},
                    "colors": {"offset": len(pos_bytes) + len(mag_bytes), "length": len(col_bytes), "dtype": "uint8", "components": 3},
                    "catalogIndices": {"offset": idx_offset, "length": len(idx_bytes), "dtype": "uint32", "components": 1},
                },
            }
            if extra_metadata:
                metadata.update(extra_metadata)
            if visual_bytes:
                metadata["bufferLayout"]["visualMagnitudes"] = {
                    "offset": idx_offset + len(idx_bytes), "length": len(visual_bytes),
                    "dtype": "float32", "components": 1,
                }
            self._wire[resource_id] = (resource_id, version, metadata, buffer)
            await self._resource_publisher(resource_id, version, metadata, buffer)

        log.debug(
            "MGP: [StarCoordinator] [_build_and_publish_resource] "
            "[%s: %d estrelles, %d bytes, hash=%s]",
            resource_id, n, total_bytes, content_hash,
        )

    async def _publish_status(self) -> None:
        """Publica l'estat actual del catàleg a la UI."""
        if self._status_publisher:
            status = self.get_status()
            await self._status_publisher({
                "type": "star_catalog_status",
                "gaiaAvailability": status.gaia_availability.value,
                "effectiveSource": status.effective_source,
                "reconciliation": self._resident.counts if self._resident else {},
                "generalStarCount": status.general_star_count,
                "fallbackStarCount": status.fallback_star_count,
                "deepResidentCount": status.deep_resident_count,
                "simbadMagnitudeLimit": self._simbad_magnitude_limit,
                "residentMagnitudeLimit": self._resident_magnitude_limit,
                "catalogMagnitudeLimit": self.catalog_magnitude_limit,
                "gaiaLibrary": dict(self._gaia_library),
                "catalogMode": self._catalog_mode,
                "availableCatalogs": dict(self._available_catalogs),
                "automaticSelection": self._preferred_mode is None,
                "catalogVersion": self.catalog_version.version if self.catalog_version else None,
                "selectionError": self._selection_error,
            })


def _concat_batches(batches: list[StarBatch]) -> StarBatch:
    merged_simbad: dict[int, dict[str, Any]] = {}
    merged_namespaces: dict[int, str] = {}
    base_ns = batches[0].namespace
    offset = 0
    for b in batches:
        if b.simbad:
            for k, v in b.simbad.items():
                merged_simbad[offset + k] = v
        if b.source_namespaces:
            for k, v in b.source_namespaces.items():
                merged_namespaces[offset + k] = v
        elif b.namespace != base_ns:
            for k in range(len(b)):
                merged_namespaces[offset + k] = b.namespace
        offset += len(b)
    return StarBatch(
        ra=np.concatenate([b.ra for b in batches]),
        dec=np.concatenate([b.dec for b in batches]),
        mag=np.concatenate([b.mag for b in batches]),
        bp_rp=np.concatenate([b.bp_rp for b in batches]),
        source_id=np.concatenate([b.source_id for b in batches]),
        namespace=base_ns,
        source_namespaces=merged_namespaces,
        simbad=merged_simbad,
    )


def _filter_deep_gaia_fast(
    batch: StarBatch,
    resident_limit: float,
    photometric_limit: float,
    seen_gaia_ids: np.ndarray,
) -> StarBatch:
    """Filtratge i deduplicació vectoritzats en NumPy per a lots Gaia purs."""
    mask = (batch.mag > resident_limit) & (batch.mag <= photometric_limit)
    if not np.any(mask):
        return _slice_batch(batch, np.empty(0, dtype=np.int64))
    sub = batch if np.all(mask) else _slice_batch(batch, np.flatnonzero(mask))
    if len(sub) > 1:
        _, unique_idx = np.unique(sub.source_id, return_index=True)
        if len(unique_idx) < len(sub):
            unique_idx.sort()
            sub = _slice_batch(sub, unique_idx)
    if seen_gaia_ids.size > 0 and len(sub) > 0:
        keep = ~np.isin(sub.source_id, seen_gaia_ids, assume_unique=True)
        if not np.all(keep):
            sub = _slice_batch(sub, np.flatnonzero(keep))
    return sub


def _filter_deep_batch(
    batch: StarBatch,
    resident_limit: float,
    photometric_limit: float,
    seen: set[object],
) -> tuple[StarBatch, set[object]]:
    mask = (batch.mag > resident_limit) & (batch.mag <= photometric_limit)
    indices = np.flatnonzero(mask)
    keep: list[int] = []
    keys: set[object] = set()
    for index in indices:
        source_id = int(batch.source_id[index])
        key: object
        if int(index) in batch.simbad:
            key = ("simbad", batch.simbad[int(index)]["key"])
        elif source_id > 0:
            key = ("gaia", batch.source_namespaces.get(int(index),batch.namespace), source_id)
        else:
            key = (
                "position",
                round(float(batch.ra[index]), 6),
                round(float(batch.dec[index]), 6),
                round(float(batch.mag[index]), 3),
            )
        if key in seen or key in keys:
            continue
        keys.add(key)
        keep.append(int(index))
    selected = np.asarray(keep, dtype=np.int64)
    return _slice_batch(batch, selected), keys


def _merge_brightest(current: StarBatch | None, incoming: StarBatch, limit: int) -> StarBatch:
    if current is None:
        merged = incoming
    else:
        merged = StarBatch(
            ra=np.concatenate((current.ra, incoming.ra)),
            dec=np.concatenate((current.dec, incoming.dec)),
            mag=np.concatenate((current.mag, incoming.mag)),
            bp_rp=np.concatenate((current.bp_rp, incoming.bp_rp)),
            source_id=np.concatenate((current.source_id, incoming.source_id)),
            namespace=current.namespace,
            source_namespaces={**current.source_namespaces,**{len(current)+i:incoming.source_namespaces.get(i,incoming.namespace)
                for i in range(len(incoming)) if incoming.source_namespaces.get(i,incoming.namespace) != current.namespace}},
            simbad={**current.simbad, **{len(current)+i:row for i,row in incoming.simbad.items()}},
        )
    if len(merged) <= limit:
        return merged
    indices = np.argpartition(merged.mag, limit - 1)[:limit]
    indices = indices[np.argsort(merged.mag[indices], kind="stable")]
    return _slice_batch(merged, indices)


def _batch_identity_keys(batch: StarBatch) -> set[object]:
    keys: set[object] = set()
    for index in range(len(batch)):
        if index in batch.simbad:
            keys.add(("simbad",batch.simbad[index]["key"]))
            continue
        source_id = int(batch.source_id[index])
        keys.add(("gaia", batch.source_namespaces.get(index,batch.namespace), source_id) if source_id > 0 else (
            "position", round(float(batch.ra[index]), 6),
            round(float(batch.dec[index]), 6), round(float(batch.mag[index]), 3),
        ))
    return keys


def _slice_batch(batch: StarBatch, indices: np.ndarray) -> StarBatch:
    return StarBatch(
        ra=batch.ra[indices], dec=batch.dec[indices], mag=batch.mag[indices],
        bp_rp=batch.bp_rp[indices], source_id=batch.source_id[indices], namespace=batch.namespace,
        simbad={new:batch.simbad[int(old)] for new,old in enumerate(indices) if int(old) in batch.simbad},
        source_namespaces={new:batch.source_namespaces[int(old)] for new,old in enumerate(indices) if int(old) in batch.source_namespaces},
    )
