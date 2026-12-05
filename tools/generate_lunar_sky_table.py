"""Genera constants i masses d'aire de 7.1-E: PYTHONPATH=backend/src python tools/generate_lunar_sky_table.py."""
from pathlib import Path

from terralab3d.domain.sky_background.lunar_sky_brightness import (
    AEROSOL_ASYMMETRY, AEROSOL_SINGLE_SCATTER_ALBEDO, ISOTROPIC_PHASE,
    MODEL, REFERENCE_SKY_NL, airmass,
)

SAMPLES = 256
# Quadràtic en l'altura per resoldre el gradient de la columna a l'horitzó.
values = [airmass((i / (SAMPLES - 1)) ** 2) for i in range(SAMPLES)]
rows = [", ".join(f"{value:.8f}" for value in values[i:i+8])
        for i in range(0, len(values), 8)]
output = (
    "// Generat amb tools/generate_lunar_sky_table.py. No editar a mà.\n"
    f'export const LUNAR_SKY_MODEL = "{MODEL}";\n'
    f"export const LUNAR_REFERENCE_SKY_NL = {REFERENCE_SKY_NL:.8f};\n"
    f"export const LUNAR_AEROSOL_G = {AEROSOL_ASYMMETRY};\n"
    f"export const LUNAR_AEROSOL_ALBEDO = {AEROSOL_SINGLE_SCATTER_ALBEDO};\n"
    f"export const LUNAR_ISOTROPIC_PHASE = {ISOTROPIC_PHASE:.12f};\n"
    f"export const LUNAR_SKY_SAMPLES = {SAMPLES};\n"
    "export const LUNAR_SKY_AIRMASS = [\n  " + ",\n  ".join(rows) + ",\n];\n"
)
root = Path(__file__).resolve().parents[1]
(root / "frontend/src/domain/lunarSkyTable.ts").write_text(output, encoding="utf-8")
