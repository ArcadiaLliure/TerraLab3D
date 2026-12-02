"""Genera o reprocessa el snapshot SIMBAD local de TerraLab3D."""
import argparse
import json
from pathlib import Path
import sys
from threading import Event

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend" / "src"))
from terralab3d.infrastructure.adapters.simbad_catalog import snapshot_path
from terralab3d.infrastructure.resources.simbad_acquirer import acquire_catalog


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--archive", type=Path, help="Directori local dels originals VOTable")
    parser.add_argument("--replay", action="store_true", help="Reprocessa originals sense xarxa")
    parser.add_argument("--max-magnitude", type=float, help="Amplia la biblioteca local per lots fins a aquesta magnitud V")
    args = parser.parse_args()
    if args.replay and not args.archive:
        parser.error("--replay requereix --archive")
    if args.max_magnitude is not None:
        if args.output or args.archive or args.replay:
            parser.error("--max-magnitude utilitza la biblioteca configurada i els seus checkpoints locals")
        from terralab3d.infrastructure.resources.simbad_batches import acquire
        def progress(done, pending, message):
            print(f"{done} lots verificats · {message}", flush=True)
        result = acquire(args.max_magnitude, Event(), progress)
    else:
        result = acquire_catalog(args.output or snapshot_path(), Event(), archive=args.archive, replay=args.replay)
    print(json.dumps(result, ensure_ascii=True, indent=2))
