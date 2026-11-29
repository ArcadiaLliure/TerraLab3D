"""Fotometria de representació. La magnitud instrumental i la V visual es mantenen separades."""
import numpy as np

from .calculations import bp_rp_to_rgb_uint8, visual_contrast_magnitudes
from .models import StarBatch


def visual_values(batch: StarBatch):
    gaia = np.ones(len(batch), dtype=bool)
    for index in batch.simbad:
        gaia[index] = batch.source_id[index] != 0
    converted = visual_contrast_magnitudes(batch.mag, batch.bp_rp, gaia)
    visual = batch.mag.copy() if converted is None else converted
    colors = bp_rp_to_rgb_uint8(batch.bp_rp)
    colors[~np.isfinite(batch.bp_rp)] = 255
    for index, row in batch.simbad.items():
        visual[index] = row["v"]
        if np.isfinite(batch.bp_rp[index]) or row["b"] is None:
            continue
        bv = row["b"]-row["v"]
        if -.4 <= bv <= 2.0:
            # Ballesteros (2012), eq. 14. Aproximació de color, normalitzada a blanc de 6500 K.
            temperature = 4600*(1/(.92*bv+1.7)+1/(.92*bv+.62))
            wavelengths = np.array([610.,550.,460.])
            ratio = np.expm1(14387769/(wavelengths*6500))/np.expm1(14387769/(wavelengths*temperature))
            colors[index] = np.rint(255*(ratio/ratio.max())**(1/2.2)).astype(np.uint8)
    return visual, colors
