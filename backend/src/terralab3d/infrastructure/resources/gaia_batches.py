"""Ampliació Gaia per regions i magnitud, amb lots locals verificats i represa."""
import hashlib
import json
import math
import uuid
from threading import Lock

import numpy as np

from .simbad_acquirer import parse_table
from .simbad_batches import split, uncovered
from .simbad_tap import BATCH_ROWS, PartitionTooLarge, query
from terralab3d.infrastructure.adapters.gaia_library import library_summary
from terralab3d.infrastructure.app_paths import resolve_gaia_data_dir

BASE = "https://gaia.ari.uni-heidelberg.de/tap/"
TABLE = "gaiadr3.gaia_source_lite"
FIELDS = "source_id,ra,dec,phot_g_mean_mag,bp_rp"
_WRITER = Lock()


def magnitude(value):
    if type(value) not in (int, float) or not math.isfinite(value) or not -27 <= value <= 100:
        raise ValueError("La magnitud G màxima ha de ser un nombre entre −27 i 100")
    return float(value)


def atomic_json(path, value):
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        temporary.write_text(json.dumps(value), encoding="utf-8")
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else default


def condition(bounds):
    low, high, ra0, ra1, dec0, dec1 = bounds
    result = f"phot_g_mean_mag<={high} AND ra>={ra0} AND ra<{ra1} AND dec>={dec0} AND dec{'<=' if dec1==90 else '<'}{dec1}"
    return result if low is None else result + f" AND phot_g_mean_mag>{low}"


def arrays(rows, bounds=None):
    """No passa mai els identificadors de 64 bits per un array float."""
    values = {
        "source_id": np.array([int(row["source_id"]) for row in rows], dtype="int64"),
        "ra": np.array([float(row["ra"]) for row in rows], dtype="float64"),
        "dec": np.array([float(row["dec"]) for row in rows], dtype="float64"),
        "phot_g_mean_mag": np.array([float(row["phot_g_mean_mag"]) for row in rows], dtype="float32"),
        "bp_rp": np.array([float(row["bp_rp"]) if row.get("bp_rp") else np.nan for row in rows], dtype="float32"),
    }
    ids, ra, dec, mag = (values[key] for key in ("source_id","ra","dec","phot_g_mean_mag"))
    valid = (ids > 0) & np.isfinite(ra) & np.isfinite(dec) & np.isfinite(mag) & (ra >= 0) & (ra < 360) & (abs(dec) <= 90)
    if not np.all(valid) or len(np.unique(ids)) != len(ids):
        raise ValueError("Gaia ha retornat identificadors o coordenades no vàlids")
    if bounds is not None:
        low, high, ra0, ra1, dec0, dec1 = bounds
        if not (np.all(mag <= high + 1e-6) and (low is None or np.all(mag > low - 1e-6))
                and np.all((ra >= ra0) & (ra < ra1) & (dec >= dec0) & (dec <= dec1))):
            raise ValueError("El lot Gaia conté files fora de l'interval demanat")
    return values


def run_query(adql, cancelled):
    return query(adql, cancelled, base=BASE, allowed_hosts=("gaia.ari.uni-heidelberg.de",),
                 user_agent="TerraLab3D/Gaia-batches-1")


def verified(directory, part):
    try:
        path = (directory / part["file"]).resolve()
        if not path.is_relative_to(directory.resolve()) or not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != part["sha256"]:
            return False
        with np.load(path, allow_pickle=False) as data:
            return len(data["source_id"]) == part["star_count"]
    except (OSError,ValueError,KeyError,TypeError):
        return False


def acquire(limit, cancelled, progress, *, directory=None, run=run_query):
    limit = magnitude(limit)
    directory = resolve_gaia_data_dir() if directory is None else directory
    directory.mkdir(parents=True, exist_ok=True)
    while not _WRITER.acquire(timeout=.2):
        if cancelled.is_set():
            raise InterruptedError("Adquisició Gaia cancel·lada")
    try:
        manifest_path = directory / "tile_manifest.json"
        journal_path = directory / "acquisition.json"
        original = read_json(manifest_path, {"version":1,"deep_tiles":[]})
        journal = read_json(journal_path, {"parts":[]})
        parts = [part for part in journal["parts"] if verified(directory, part)]
        pending = [(None,limit,0.,360.,-90.,90.)]
        general = original.get("general_tile")
        from terralab3d.infrastructure.adapters.star_catalog_adapter import GaiaStarCatalogAdapter
        adapter = GaiaStarCatalogAdapter(directory)
        general_valid = adapter.load_general_catalog() is not None
        adapter.close()
        coverage = []
        if general_valid and general and not general.get("included_in_deep"):
            high = float(general["mag_limit"])
            if not general["file"].startswith("tile_all-gaia-dr3-"):
                high = float(np.nextafter(np.float32(high),np.float32(-np.inf)))  # general històric G < límit
            coverage.append((None,high,0.,360.,-90.,90.))
        for tile in original.get("deep_tiles",[]):
            if (directory / tile["file"]).is_file() and ("sha256" not in tile or verified(directory,tile)):
                from terralab3d.infrastructure.adapters.tile_manifest import _normalize_ra_interval
                low = tile.get("mag_min")
                if low is not None and tile.get("namespace","gaia-local") != "gaia-dr3":
                    low = float(np.nextafter(np.float32(low),np.float32(-np.inf)))  # tessel·les històriques G >= mínim
                for ra0,ra1 in _normalize_ra_interval(tile["ra_min"],tile["ra_max"]):
                    if ra1 > ra0:
                        coverage.append((low,tile["mag_max"],ra0,ra1,tile["dec_min"],tile["dec_max"]))
        coverage.extend(tuple(part["bounds"]) for part in parts)
        for covered in coverage:
            if covered[1] is not None:
                pending = [piece for bounds in pending for piece in uncovered(bounds,covered)]
        while pending:
            if cancelled.is_set():
                raise InterruptedError("Adquisició Gaia cancel·lada")
            bounds = pending.pop(0)
            where = condition(bounds)
            key = hashlib.sha256(where.encode()).hexdigest()
            progress(len(parts),len(pending)+1,f"Preparant lot · fins a G={bounds[1]:g}")
            try:
                expected = int(parse_table(run(f"SELECT COUNT(*) AS n FROM {TABLE} WHERE {where}", cancelled))[0]["n"])
                if expected >= BATCH_ROWS:
                    raise PartitionTooLarge("Cal dividir el lot Gaia")
                rows = parse_table(run(f"SELECT {FIELDS} FROM {TABLE} WHERE {where}",cancelled)) if expected else []
                if len(rows) != expected:
                    raise ValueError("La cardinalitat del lot Gaia no coincideix amb el recompte TAP")
                values = arrays(rows,bounds)
            except PartitionTooLarge:
                pending[0:0] = split(bounds)
                continue
            filename = f"tile-gaia-dr3-{key}.npz"
            target = directory / filename
            temporary = target.with_name("."+filename+".tmp")
            try:
                with temporary.open("wb") as handle:
                    np.savez_compressed(handle,**values)
                if cancelled.is_set():
                    raise InterruptedError("Adquisició Gaia cancel·lada")
                temporary.replace(target)
            finally:
                temporary.unlink(missing_ok=True)
            low,high,ra0,ra1,dec0,dec1 = bounds
            part = dict(id=key,file=filename,mag_min=low,mag_max=high,ra_min=ra0,ra_max=ra1,dec_min=dec0,dec_max=dec1,
                        star_count=expected,namespace="gaia-dr3",bounds=bounds,
                        sha256=hashlib.sha256(target.read_bytes()).hexdigest(),query=f"SELECT {FIELDS} FROM {TABLE} WHERE {where}")
            parts.append(part)
            atomic_json(journal_path,{"requestedMagnitudeLimit":limit,"endpoint":BASE,"parts":parts})
            progress(len(parts),len(pending),f"Lot verificat · {expected:,} registres · fins a G={high:g}")
        if not general_valid:
            # La base és un cau de recursos limitat per memòria, no un tall G=8.
            selected = None
            for part in parts:
                with np.load(directory/part["file"],allow_pickle=False) as data:
                    current = {key:data[key] for key in FIELDS.split(",")}
                joined = current if selected is None else {key:np.concatenate((selected[key],current[key])) for key in current}
                indices = np.argsort(joined["phot_g_mean_mag"],kind="stable")[:100_000]
                selected = {key:value[indices] for key,value in joined.items()}
            if selected is None or not len(selected["source_id"]):
                raise ValueError("No hi ha estrelles Gaia amb els filtres demanats")
            filename = f"tile_all-gaia-dr3-{uuid.uuid4().hex}.npz"
            np.savez_compressed(directory/filename,**selected)
            general = dict(file=filename,mag_limit=float(selected["phot_g_mean_mag"].max()),
                           star_count=len(selected["source_id"]),included_in_deep=True)
        if cancelled.is_set():
            raise InterruptedError("Adquisició Gaia cancel·lada")
        tiles = {tile["file"]:tile for tile in original.get("deep_tiles",[])}
        tiles.update({part["file"]:{k:v for k,v in part.items() if k != "bounds"} for part in parts})
        if parts:
            if manifest_path.is_file():
                digest = hashlib.sha256(manifest_path.read_bytes()).hexdigest()
                backup = directory / f"tile_manifest.before-{digest}.json"
                if not backup.exists():
                    backup.write_bytes(manifest_path.read_bytes())
            atomic_json(manifest_path,{**original,"general_tile":general,"deep_tiles":list(tiles.values()),
                                       "requestedMagnitudeLimit":limit,"endpoint":BASE})
        return dict(library_summary(directory) or {},requestedMagnitudeLimit=limit)
    finally:
        _WRITER.release()
