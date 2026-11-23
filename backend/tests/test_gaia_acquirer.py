import json
from threading import Event

import numpy as np
import pytest

from terralab3d.infrastructure.resources.gaia_acquirer import install_gaia_result
from terralab3d.infrastructure.resources.installation_repository import ResourceInstallationRepository
from terralab3d.domain.resources.models import ResourceInstallState


def test_install_gaia_result_preserves_deep_tiles_and_rejects_failed_replacement(tmp_path):
    manifest_path = tmp_path / "tile_manifest.json"
    deep_tiles = [{"file": "tile_deep.npz", "mag_limit": 11}]
    manifest_path.write_text(json.dumps({"version": 1, "deep_tiles": deep_tiles}), encoding="utf-8")
    response = b"source_id,ra,dec,phot_g_mean_mag,bp_rp\n5853498713190525696,110.1,-20.5,7.3,\n"
    cancelled = Event()

    assert install_gaia_result(response, tmp_path, cancelled) == 1
    installed = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert installed["deep_tiles"] == deep_tiles
    with np.load(tmp_path / installed["general_tile"]["file"]) as tile:
        assert tile["source_id"].tolist() == [5853498713190525696]
        assert np.isnan(tile["bp_rp"][0])

    with pytest.raises(ValueError):
        install_gaia_result(response.replace(b"110.1", b"400.1"), tmp_path, cancelled)
    cancelled.set()
    with pytest.raises(InterruptedError):
        install_gaia_result(response, tmp_path, cancelled)

    assert json.loads(manifest_path.read_text(encoding="utf-8")) == installed
    assert len(list(tmp_path.glob("*.npz"))) == 1


def test_discovery_allows_reinstall_when_gaia_file_is_unreadable(tmp_path, monkeypatch):
    monkeypatch.setenv("TERRALAB_DATA_ROOT", str(tmp_path))
    gaia = tmp_path / "data" / "sky" / "gaia"
    gaia.mkdir(parents=True)
    (gaia / "tile_all.npz").write_bytes(b"not an archive")
    repository = ResourceInstallationRepository()
    for variant in ("local", "dr3"):
        repository.set_resource_state("sky.stars.full", ResourceInstallState.READY, variant)

    repository.discover_existing_resources()

    for variant in ("local", "dr3"):
        assert repository.get_resource_state("sky.stars.full", variant)["status"] == "NOT_INSTALLED"
