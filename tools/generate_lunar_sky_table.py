"""Genera la taula visual separable de 7.1-E: PYTHONPATH=backend/src python tools/generate_lunar_sky_table.py."""
from pathlib import Path

from terralab3d.domain.sky_background.lunar_sky_brightness import (
    MODEL, REFERENCE_SKY_NL, SCATTERING_SCALE, VISUAL_EXTINCTION,
    angular_scattering, broad_angular_scattering, sightline_scattering,
)

SAMPLES = 256
values = []
for i in range(SAMPLES):
    t = i / (SAMPLES - 1)
    values.extend((angular_scattering(t * 180) / SCATTERING_SCALE,
                   sightline_scattering(t, VISUAL_EXTINCTION),
                   broad_angular_scattering(t * 180) / SCATTERING_SCALE, 0.0))
rows = [", ".join(f"{value:.8f}" for value in values[i:i+8])
        for i in range(0, len(values), 8)]
output = (
    "// Generat amb tools/generate_lunar_sky_table.py. No editar a mà.\n"
    f'export const LUNAR_SKY_MODEL = "{MODEL}";\n'
    f"export const LUNAR_SKY_EXTINCTION = {VISUAL_EXTINCTION};\n"
    f"export const LUNAR_REFERENCE_SKY_NL = {REFERENCE_SKY_NL:.8f};\n"
    f"export const LUNAR_SKY_SAMPLES = {SAMPLES};\n"
    "export const LUNAR_SKY_TABLE = [\n  " + ",\n  ".join(rows) + ",\n];\n"
)
root = Path(__file__).resolve().parents[1]
(root / "frontend/src/domain/lunarSkyTable.ts").write_text(output, encoding="utf-8")
