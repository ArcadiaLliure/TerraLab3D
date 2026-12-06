"""Diagnòstic de píxels atípics a fora dels anells en preses WFPC2/PC1."""
from __future__ import annotations

import numpy as np
from scipy.ndimage import binary_dilation, label, median_filter, uniform_filter

# STScI WFPC2 Instrument Handbook, taula 4.4. ATODGAIN=15 és el
# nom del mode del detector, no una conversió d'exactament 15 e⁻/DN.
GAIN_READ_NOISE = {7: (7.12,5.24), 15: (13.99,7.02)}


def flag_outer_outliers(counts, quality, outer_zone, camera_gain):
    """No modifica el FITS: censura impulsos localment significatius al control.

    La zona de diagnòstic no inclou l'ε ni les dues vores del seu estimador.
    El criteri no sap quina amplada equivalent hauria de produir cap corba.
    """
    if counts.ndim!=2 or counts.shape!=quality.shape or counts.shape!=outer_zone.shape:
        raise ValueError("Format invàlid del mapa de píxels atípics")
    if camera_gain not in GAIN_READ_NOISE:
        raise ValueError("Guany PC1 no documentat en el diagnòstic")
    gain, read_e = GAIN_READ_NOISE[camera_gain]
    good = quality & np.isfinite(counts)
    local = median_filter(np.where(good,counts,0.),size=7,mode="reflect")
    # Una finestra amb molts DQ no dona una mediana local comparable.
    enough = uniform_filter(good.astype(float),size=7,mode="constant") >= .9
    sigma = np.sqrt(np.maximum(0,local)*gain+read_e**2)/gain
    z = (counts-local)/sigma
    seeds = outer_zone & good & enough & (z>=8.)
    # Un únic pas permet censurar les vores del mateix impuls si també són
    # positives i significatives, sense créixer fins a difracció difusa.
    linked = binary_dilation(seeds,structure=np.ones((3,3),dtype=bool))
    flagged = outer_zone & good & enough & (seeds | (linked & (z>=3.)))
    regions, count = label(flagged,structure=np.ones((3,3),dtype=bool))
    top = []
    for i in np.argsort(np.where(seeds,z,-np.inf),axis=None)[::-1][:12]:
        y,x = np.unravel_index(i,counts.shape)
        if not seeds[y,x]:
            break
        top.append({"detectorXY":[int(x),int(y)],"dn":float(counts[y,x]),
                    "localMedianDn":float(local[y,x]),"signalToNoiseApprox":float(z[y,x]),
                    "componentPixels":int(np.count_nonzero(regions==regions[y,x]))})
    return flagged, {"nFlagged":int(np.count_nonzero(flagged)),"nComponents":int(count),"peaks":top}
