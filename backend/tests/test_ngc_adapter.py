import tempfile
from pathlib import Path
import pytest
import struct
import numpy as np

from terralab3d.infrastructure.adapters.ngc_catalog.adapter import NgcCatalogPostProcessor, NgcFlags

def test_ngc_post_processor_basic():
    csv_content = """Name;Type;RA;Dec;Const;MajAx;MinAx;PosAng;B-Mag;V-Mag;J-Mag;H-Mag;K-Mag;SurfBr;Hubble;Cstar U-B;Cstar B-V;M;NGC;IC;Caldwell;Messier
M31;G;00:42:44.3;+41:16:09;And;190;60;35;4.36;3.44;1.939;1.196;0.867;13.6;SA(s)b;;;;224;;14;31
M42;Cl+N;05:35:17.3;-05:23:28;Ori;66;60;0;4;;;;;;;;;;1976;;;42
FakeStar;*;00:00:00.0;+00:00:00;XYZ;;;;;;;;;;;;;;;;;
EmptyData;GCl;12:00:00.0;-10:00:00;XYZ;;;;;;;;;;;;;;;;;
"""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_path = Path(tmpdir)
        csv_file = tmp_path / "NGC.csv"
        csv_file.write_text(csv_content, encoding="utf-8")
        
        processor = NgcCatalogPostProcessor()
        res = processor.process(csv_file, tmp_path)
        
        assert res.render_path.exists()
        
        # Read the binary data
        with open(res.render_path, "rb") as f:
            data = f.read()
            
        assert res.metadata["recordCount"] == 4
        assert res.metadata["renderableCount"] == 3  # FakeStar is * which is not eligible
        
        # Layout test
        import json
        meta_file = tmp_path / "sky.ngc.json"
        with open(meta_file, "r") as f:
            meta = json.load(f)
            
        layout = meta["bufferLayout"]
        
        # Verify M31 (index 0)
        flags_offset = layout["flags"]["offset"]
        flags_buf = data[flags_offset:flags_offset + 4*4]
        flags = np.frombuffer(flags_buf, dtype=np.uint32)
        
        # M31: eligible (yes), major (yes), minor (yes), PA (yes), MAG (yes, V-Mag=3.44 -> MAG_IS_V), SurfBr (yes, 13.6)
        m31_flags = flags[0]
        assert bool(m31_flags & NgcFlags.RENDER_ELIGIBLE)
        assert bool(m31_flags & NgcFlags.HAS_MAJOR)
        assert bool(m31_flags & NgcFlags.HAS_MINOR)
        assert bool(m31_flags & NgcFlags.HAS_PA)
        assert bool(m31_flags & NgcFlags.HAS_MAG)
        assert bool(m31_flags & NgcFlags.MAG_IS_V)
        assert not bool(m31_flags & NgcFlags.MAG_IS_B)
        assert bool(m31_flags & NgcFlags.HAS_SURFACE_BRIGHTNESS)
        
        # M42: eligible (yes), major (yes), minor (yes), PA (yes), MAG (yes, B-Mag=4 -> MAG_IS_B)
        m42_flags = flags[1]
        assert bool(m42_flags & NgcFlags.RENDER_ELIGIBLE)
        assert bool(m42_flags & NgcFlags.HAS_MAG)
        assert bool(m42_flags & NgcFlags.MAG_IS_B)
        
        # FakeStar was skipped, so index 2 is now EmptyData
        empty_flags = flags[2]
        assert bool(empty_flags & NgcFlags.RENDER_ELIGIBLE)
        assert not bool(empty_flags & NgcFlags.HAS_MAJOR)
        assert not bool(empty_flags & NgcFlags.HAS_MAG)


def test_annex_openngc_cerca_index_i_migracio(tmp_path, monkeypatch):
    import hashlib
    from terralab3d.domain.deep_sky.models import DeepSkyKind
    from terralab3d.domain.search.calculations import DefaultSearchNormalizationCalculator
    from terralab3d.domain.search.indexer import AstronomicalSearchIndex
    from terralab3d.domain.search.models import SearchQuery, SearchTargetKind
    from terralab3d.infrastructure.adapters.ngc_catalog import adapter

    source = tmp_path / "NGC.csv"
    source.write_text(
        "Name;Type;RA;Dec;M;Common names\nNGC1432;RfN;03:45:49.6;+24:22:05;;Maia Nebula\n",
        encoding="utf-8",
    )
    cache = tmp_path / "cache"

    class Repository:
        def get_resource_state(self, *_):
            return {"resolvedPath": str(source)}

        def resolve_render_asset(self, *_):
            return cache / "ngc_index.bin"

        def set_resource_state(self, *_, **kwargs):
            self.metadata = kwargs["manifest_data"]

    repo = Repository()
    catalog = adapter.NgcCatalogAdapter(repo)
    monkeypatch.setattr(catalog, "_resolve_csv_source", lambda: source)
    monkeypatch.setattr(adapter, "resolve_derived_resource_dir", lambda _: cache)
    old = adapter.NgcCatalogPostProcessor().process(source, cache).metadata
    assert old["objectLabels"] == ["NGC1432 · Maia Nebula"]
    old_version = catalog.load_visibility_snapshot()[0].version

    monkeypatch.setattr(adapter, "_PINNED_NGC_SHA256", hashlib.sha256(source.read_bytes()).hexdigest())
    # Una instància nova representa el reinici després d'actualitzar TerraLab.
    catalog = adapter.NgcCatalogAdapter(repo)
    monkeypatch.setattr(catalog, "_resolve_csv_source", lambda: source)
    index, records = catalog.load_visibility_snapshot()
    cluster, = (record for record in records if record.messier_nr == 45)
    assert cluster.name == "Mel022"
    assert cluster.kind is DeepSkyKind.OPEN_CLUSTER
    assert cluster.ra_deg == pytest.approx(56.8691667)
    assert cluster.dec_deg == pytest.approx(24.1052778)
    assert index.version != old_version and catalog.load_fixed_visibility_catalog() is index

    search = AstronomicalSearchIndex(DefaultSearchNormalizationCalculator())
    search.build_index([], catalog.load_search_objects(), [])
    for term, expected in (("M45", "Mel022"), ("Plèiades", "Mel022"), ("NGC 1432", "NGC1432")):
        result = search.search(SearchQuery(text=term, kinds=frozenset({SearchTargetKind.DEEP_SKY}), limit=1))
        assert result[0].target_ref == expected

    metadata, _ = catalog.load_index()
    assert metadata["objectLabels"][0] == old["objectLabels"][0]
    assert "M45 · Mel022 · Pleiades" in metadata["objectLabels"]
    assert repo.metadata["openNgcAddendum"] == "openngc-addendum-da90466.csv"
    assert catalog.load_index()[0] == metadata
