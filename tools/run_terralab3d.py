"""Engega TerraLab3D des de l'arbre de treball que conté aquest fitxer."""

import sys
from pathlib import Path


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend" / "src"))
    from terralab3d.__main__ import main

    raise SystemExit(main())
