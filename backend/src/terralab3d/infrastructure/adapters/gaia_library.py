"""Inventari de la biblioteca Gaia local, separat dels recursos residents de la vista."""
from pathlib import Path
import json

from .tile_manifest import TileManifest
from terralab3d.infrastructure.app_paths import resolve_gaia_data_dir


def library_summary(directory: Path | None = None):
    directory = Path(directory) if directory is not None else resolve_gaia_data_dir()
    manifest_path = directory / "tile_manifest.json"
    if not manifest_path.is_file():
        return None
    manifest = TileManifest()
    manifest.load(manifest_path)
    general = manifest.get_general_tile()
    entries = [entry for entry in manifest.deep_tiles if entry.file_path.is_file()]
    general_count = general.star_count if general.file_path.is_file() else 0
    limits = [entry.mag_max for entry in entries if entry.mag_max is not None]
    if general_count and general.mag_max is not None:
        limits.append(general.mag_max)
    raw = json.loads(manifest_path.read_text(encoding="utf-8"))
    return {
        "generalStarCount": general_count,
        "deepStarCount": sum(entry.star_count for entry in entries),
        "starCount": (0 if raw.get("general_tile",{}).get("included_in_deep") else general_count) + sum(entry.star_count for entry in entries),
        "tileCount": len(entries),
        "declaredTileCount": len(manifest.deep_tiles),
        "magnitudeLimit": max(limits) if limits else None,
        "generalMagnitudeLimit": general.mag_max,
        "missingTileCount": len(manifest.deep_tiles) - len(entries),
    }
