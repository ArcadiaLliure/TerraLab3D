"""Lectura local dels catàlegs SIMBAD i Gaia i de les tesel·les profundes."""
from __future__ import annotations

import zipfile
import sqlite3
from dataclasses import replace
import logging
import math
from pathlib import Path
from typing import Iterator

import numpy as np

from terralab3d.domain.stars.models import (
    GaiaAvailability,
    StarBatch,
)
from terralab3d.infrastructure.adapters.simbad_catalog import read_snapshot, snapshot_path
from terralab3d.infrastructure.app_paths import resolve_gaia_data_dir

log = logging.getLogger("terralab3d.catalog")

# ─── Helpers ──────────────────────────────────────────────────────────

def _read_tile_npz(path: Path) -> dict[str, np.ndarray]:
    """Llegeix una tesela .npz i retorna arrays en memòria."""
    tile_path = Path(path).expanduser().resolve()
    with np.load(tile_path, allow_pickle=False) as data:
        ra = np.asarray(data.get("ra", data.get("RA", np.empty(0, dtype=np.float64))), dtype=np.float64)
        dec = np.asarray(data.get("dec", data.get("DEC", np.empty(0, dtype=np.float64))), dtype=np.float64)
        mag_key = "phot_g_mean_mag" if "phot_g_mean_mag" in data else "mag"
        mag = np.asarray(data.get(mag_key, np.empty(0, dtype=np.float32)), dtype=np.float32)
        bp_rp = np.asarray(
            data.get("bp_rp", np.full(len(ra), np.nan, dtype=np.float32)),
            dtype=np.float32,
        )
        ids = data.get("source_id", np.full(len(ra), -1, dtype=np.int64))
        if ids.dtype.kind not in ("i","u"):
            raise ValueError("Els identificadors Gaia requereixen enters de 64 bits")
        source_id = np.asarray(ids, dtype=np.int64)
    return {"ra": ra, "dec": dec, "mag": mag, "bp_rp": bp_rp, "source_id": source_id}


def _normalize_arrays(payload: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    """Normalitza arrays: dtype correctes, filtra NaN, ordena per magnitud."""
    ra = np.asarray(payload.get("ra", np.empty(0)), dtype=np.float64)
    dec = np.asarray(payload.get("dec", np.empty(0)), dtype=np.float64)
    mag = np.asarray(payload.get("mag", np.empty(0)), dtype=np.float32)
    bp_rp = np.asarray(
        payload.get("bp_rp", np.full(len(mag), np.nan, dtype=np.float32)),
        dtype=np.float32,
    )
    source_id = np.asarray(
        payload.get("source_id", np.full(len(mag), -1, dtype=np.int64)),
        dtype=np.int64,
    )

    row_count = len(ra)
    if any(a.ndim != 1 or len(a) != row_count for a in (ra,dec,mag,bp_rp,source_id)):
        raise ValueError("Columnes Gaia desalineades")
    if row_count <= 0:
        return _empty_arrays()

    ra = ra[:row_count]
    dec = dec[:row_count]
    mag = mag[:row_count]
    bp_rp = bp_rp[:row_count]
    source_id = source_id[:row_count]

    # Filtrar no finits
    valid = (ra >= 0) & (ra < 360) & (abs(dec) <= 90) & np.isfinite(mag)
    if not np.all(valid):
        ra = ra[valid]
        dec = dec[valid]
        mag = mag[valid]
        bp_rp = bp_rp[valid]
        source_id = source_id[valid]

    # El color de visualització té un fallback propi. Aquí conservem l'absència.
    bp_rp = np.where(np.isfinite(bp_rp), bp_rp, np.nan)

    # Ordenar per magnitud
    if mag.size > 1 and bool(np.any(mag[1:] < mag[:-1])):
        order = np.argsort(mag, kind="mergesort")
        ra = ra[order]
        dec = dec[order]
        mag = mag[order]
        bp_rp = bp_rp[order]
        source_id = source_id[order]

    return {"ra": ra, "dec": dec, "mag": mag, "bp_rp": bp_rp, "source_id": source_id}


def _empty_arrays() -> dict[str, np.ndarray]:
    return {
        "ra": np.empty(0, dtype=np.float64),
        "dec": np.empty(0, dtype=np.float64),
        "mag": np.empty(0, dtype=np.float32),
        "bp_rp": np.empty(0, dtype=np.float32),
        "source_id": np.empty(0, dtype=np.int64),
    }


def _arrays_to_batch(arrays: dict[str, np.ndarray]) -> StarBatch | None:
    if len(arrays.get("ra", ())) == 0:
        return None
    return StarBatch(
        ra=arrays["ra"],
        dec=arrays["dec"],
        mag=arrays["mag"],
        bp_rp=arrays["bp_rp"],
        source_id=arrays["source_id"],
    )


def _exact_cone_mask(
    ra: np.ndarray, dec: np.ndarray,
    ra_deg: float, dec_deg: float, radius_deg: float,
) -> np.ndarray:
    ra_rad = np.radians(np.asarray(ra, dtype=np.float64))
    dec_rad = np.radians(np.asarray(dec, dtype=np.float64))
    center_ra = math.radians(float(ra_deg))
    center_dec = math.radians(float(dec_deg))
    cos_sep = (
        np.sin(dec_rad) * math.sin(center_dec)
        + np.cos(dec_rad) * math.cos(center_dec) * np.cos(ra_rad - center_ra)
    )
    return cos_sep >= math.cos(math.radians(float(radius_deg)))


# ─── Fallback Adapter ─────────────────────────────────────────────────

class FallbackStarCatalogAdapter:
    """Lector local SIMBAD. L'absència del recurs és recuperable des del gestor."""

    def get_availability(self) -> GaiaAvailability:
        return GaiaAvailability.NOT_CONFIGURED

    def load_general_catalog(self, *, mag_limit: float | None = None) -> StarBatch | None:
        return None

    @staticmethod
    def load_simbad() -> list[dict]:
        try:
            from .simbad_store import load_general
            general = load_general()
            if general is not None:
                return general
            return read_snapshot(snapshot_path())[1]
        except (OSError, ValueError, TypeError, KeyError, zipfile.BadZipFile, sqlite3.Error) as exc:
            log.warning("SIMBAD local no disponible: %s", exc)
            return []

    def query_cone(
        self, ra_deg: float, dec_deg: float, radius_deg: float, mag_limit: float,
        *, max_batch_rows: int = 1_000_000,
    ) -> Iterator[StarBatch]:
        from .simbad_store import cone_records
        from terralab3d.domain.stars.reconciliation import reconcile
        records = []
        for row in cone_records(ra_deg, dec_deg, radius_deg, mag_limit):
            records.append(row)
            if len(records) >= min(max_batch_rows, 10000):
                batch = reconcile(None, records).batch
                if batch is not None:
                    yield _slice_simbad_cone(batch, ra_deg, dec_deg, radius_deg)
                records = []
        if records:
            batch = reconcile(None, records).batch
            if batch is not None:
                yield _slice_simbad_cone(batch, ra_deg, dec_deg, radius_deg)

    @property
    def magnitude_limit(self):
        from .simbad_store import summary
        state = summary()
        return state["magnitudeLimit"] if state else 6.5

    def close(self) -> None:
        pass


def _slice_simbad_cone(batch, ra, dec, radius):
    indices = np.flatnonzero(_exact_cone_mask(batch.ra,batch.dec,ra,dec,radius))
    return StarBatch(batch.ra[indices],batch.dec[indices],batch.mag[indices],batch.bp_rp[indices],
                     batch.source_id[indices],namespace=batch.namespace,
                     simbad={new:batch.simbad[int(old)] for new,old in enumerate(indices)})


# ─── Gaia Adapter ─────────────────────────────────────────────────────

class GaiaStarCatalogAdapter:
    """Adaptador Gaia real amb tiles NPZ, manifest i suplement d'estrelles brillants.

    Gaia es resol prioritàriament des del path especificat, o automàticament des de
    `resolve_gaia_data_dir()` (ex. `I:\\TerraLab\\data\\sky\\gaia`).
    """

    def __init__(self, gaia_path: str | Path | None = None) -> None:
        self._gaia_dir: Path | None = None
        self._availability = GaiaAvailability.NOT_CONFIGURED
        self._manifest = None
        self._general_data: StarBatch | None = None
        self._closed = False
        self._general_namespace = "gaia-local"

        if gaia_path is None:
            # Resoldre automàticament des de la llibreria de dades
            resolved = resolve_gaia_data_dir()
            if resolved.exists():
                candidate = resolved
            else:
                self._availability = GaiaAvailability.NOT_CONFIGURED
                return
        else:
            candidate = Path(gaia_path).expanduser().resolve()

        if not candidate.exists():
            self._availability = GaiaAvailability.UNAVAILABLE
            log.warning(
                "MGP: [GaiaAdapter] [__init__] [Ruta Gaia no trobada: %s]",
                candidate,
            )
            return

        # Determinar directori base
        if candidate.is_file():
            self._gaia_dir = candidate.parent
            manifest_file = candidate
        else:
            self._gaia_dir = candidate
            manifest_file = candidate / "tile_manifest.json"

        # Intentar carregar manifest
        if not manifest_file.exists():
            general_npz = self._gaia_dir / "tile_all.npz"
            if general_npz.exists():
                self._availability = GaiaAvailability.AVAILABLE
                log.debug(
                    "MGP: [GaiaAdapter] [__init__] [Gaia disponible sense manifest: %s]",
                    general_npz,
                )
            else:
                self._availability = GaiaAvailability.MANIFEST_MISSING
                log.warning(
                    "MGP: [GaiaAdapter] [__init__] [Manifest absent: %s]",
                    manifest_file,
                )
            return

        try:
            from terralab3d.infrastructure.adapters.tile_manifest import TileManifest
            self._manifest = TileManifest()
            self._manifest.load(manifest_file)
            self._availability = GaiaAvailability.AVAILABLE
            log.debug(
                "MGP: [GaiaAdapter] [__init__] [Gaia disponible amb manifest a %s: %d deep tiles]",
                self._gaia_dir,
                len(self._manifest.deep_tiles),
            )
        except Exception as exc:
            self._availability = GaiaAvailability.MANIFEST_INVALID
            log.error(
                "MGP: [GaiaAdapter] [__init__] [Manifest invàlid: %s]", exc
            )

    def get_availability(self) -> GaiaAvailability:
        return self._availability

    def load_general_catalog(self, *, mag_limit: float | None = None) -> StarBatch | None:
        if self._closed:
            return None
        if self._general_data is not None:
            return self._filter_general(mag_limit)
        if self._availability not in (
            GaiaAvailability.AVAILABLE,
            GaiaAvailability.READY,
            GaiaAvailability.PARTIAL,
        ):
            return None

        try:
            if self._manifest is not None:
                general_tile = self._manifest.get_general_tile()
                path = general_tile.file_path
            elif self._gaia_dir is not None:
                path = self._gaia_dir / "tile_all.npz"
            else:
                return None

            if not path.exists():
                self._availability = GaiaAvailability.UNAVAILABLE
                log.warning(
                    "MGP: [GaiaAdapter] [load_general_catalog] "
                    "[Fitxer general absent: %s]", path,
                )
                return None

            raw = _read_tile_npz(path)
            normalized = _normalize_arrays(raw)

            batch = _arrays_to_batch(normalized)
            if batch is None:
                return None
            # Nom versionat generat per l'adquisició oficial del gestor.
            self._general_namespace = "gaia-dr3" if path.name.startswith("tile_all-gaia-dr3-") else "gaia-local"
            self._general_data = replace(batch, namespace=self._general_namespace)
            self._availability = GaiaAvailability.READY
            n = len(normalized["ra"])
            log.debug(
                "MGP: [GaiaAdapter] [load_general_catalog] "
                "[General carregat: %d estrelles, filtre de magnitud=%s]",
                n, mag_limit,
            )
            return self._filter_general(mag_limit)

        except Exception as exc:
            self._availability = GaiaAvailability.ERROR
            log.error(
                "MGP: [GaiaAdapter] [load_general_catalog] [Error: %s]", exc
            )
            return None

    def _filter_general(self, mag_limit: float | None) -> StarBatch | None:
        batch = self._general_data
        if batch is None or mag_limit is None:
            return batch
        indices = np.flatnonzero(batch.mag <= float(mag_limit) + 1e-6)
        return replace(batch, **{key: getattr(batch, key)[indices]
                                for key in ("ra", "dec", "mag", "bp_rp", "source_id")})

    def query_cone(
        self, ra_deg: float, dec_deg: float, radius_deg: float, mag_limit: float,
        *, max_batch_rows: int = 1_000_000,
    ) -> Iterator[StarBatch]:
        """Consulta de con per deep tiles (out-of-core)."""
        if self._closed or self._manifest is None:
            return

        entries = self._manifest.get_tiles_for_region(ra_deg, dec_deg, radius_deg)
        for entry in entries:
            if self._closed:
                return
            if not entry.file_path.exists():
                continue
            if entry.mag_min > mag_limit:
                continue
            try:
                raw = _read_tile_npz(entry.file_path)
                normalized = _normalize_arrays(raw)
                if len(normalized["ra"]) == 0:
                    continue

                mask = normalized["mag"] <= float(mag_limit) + 1e-6
                cone = _exact_cone_mask(
                    normalized["ra"], normalized["dec"],
                    ra_deg, dec_deg, radius_deg,
                )
                combined = mask & cone
                if not np.any(combined):
                    continue

                batch_arrays = {
                    k: v[combined] for k, v in normalized.items()
                }
                batch = _arrays_to_batch(batch_arrays)
                if batch is not None:
                    yield replace(batch, namespace=entry.namespace)

            except Exception as exc:
                log.warning(
                    "MGP: [GaiaAdapter] [query_cone] [Error tile %s: %s]",
                    entry.tile_id, exc,
                )

    def close(self) -> None:
        self._closed = True
        self._general_data = None
        self._manifest = None
        log.debug("MGP: [GaiaAdapter] [close] [Adapter tancat]")


# ─── Factory ──────────────────────────────────────────────────────────

def create_star_catalog_adapter(
    gaia_path: str | Path | None = None,
) -> GaiaStarCatalogAdapter | FallbackStarCatalogAdapter:
    """Utilitza només SIMBAD en l'arrencada ordinària.

    La ruta Gaia explícita es conserva per als controls de reconciliació històrics.
    Tenir Gaia instal·lat a la biblioteca no l'activa al camp estel·lar.
    """
    if gaia_path is None:
        return FallbackStarCatalogAdapter()

    adapter = GaiaStarCatalogAdapter(gaia_path)
    if adapter.get_availability() in (
        GaiaAvailability.NOT_CONFIGURED,
        GaiaAvailability.UNAVAILABLE,
        GaiaAvailability.MANIFEST_MISSING,
        GaiaAvailability.MANIFEST_INVALID,
    ):
        log.debug(
            "MGP: [create_star_catalog_adapter] [Gaia=%s → fallback]",
            adapter.get_availability().value,
        )
        return FallbackStarCatalogAdapter()

    return adapter
