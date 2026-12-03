"""Fotometria de representació. La magnitud instrumental i la V visual es mantenen separades."""
import numpy as np

from .calculations import bp_rp_to_rgb_uint8, visual_contrast_magnitudes
from .models import StarBatch
from .stellar_color import temperature_to_srgb_uint8


def visual_values(batch: StarBatch):
    gaia = np.ones(len(batch), dtype=bool)
    for index in batch.simbad:
        gaia[index] = batch.source_id[index] != 0
    converted = visual_contrast_magnitudes(batch.mag, batch.bp_rp, gaia)
    visual = batch.mag.copy() if converted is None else converted
    colors = bp_rp_to_rgb_uint8(batch.bp_rp)
    colors[~np.isfinite(batch.bp_rp)] = 255
    johnson_indices, temperatures = [], []
    for index, row in batch.simbad.items():
        visual[index] = row["v"]
        if np.isfinite(batch.bp_rp[index]) or row["b"] is None:
            continue
        bv = row["b"]-row["v"]
        if np.isfinite(bv):
            # Ballesteros (2012), eq.14; acotat suaument al domini vàlid sense mutar B/V.
            bv_clamped = max(-0.4, min(2.0, float(bv)))
            temperature = 4600*(1/(.92*bv_clamped+1.7)+1/(.92*bv_clamped+.62))
            johnson_indices.append(index)
            temperatures.append(temperature)
    if johnson_indices:
        colors[johnson_indices] = temperature_to_srgb_uint8(temperatures)
    return visual, colors
