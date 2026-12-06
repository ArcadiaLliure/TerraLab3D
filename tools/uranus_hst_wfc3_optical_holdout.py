"""Injecció d'un arc artificial abans d'ajustar el disc WFC3; no és fotometria."""
from __future__ import annotations

import numpy as np
from scipy.signal import fftconvolve

from uranus_hst_wfc3_radial_holdout import CENTER_KM, HELD_OUT_KM, train

SOURCE_SIGMA_KM = 100
PEAK_E = 5.


def signal(focal, kernel):
    """Integra un perfil finit per subpíxel, només lluny del disc projectat."""
    x, y = focal[...,0], focal[...,1]
    dx_y, dx_x = np.gradient(x)
    dy_y, dy_x = np.gradient(y)
    source = np.zeros_like(x)
    offsets = (np.arange(8)+.5)/8-.5
    for ox in offsets:
        for oy in offsets:
            u = x + ox*dx_x + oy*dx_y
            v = y + ox*dy_x + oy*dy_y
            radius = np.hypot(u,v)
            # Més ample que l'ansa mesurada perquè la PSF hi pugui difondre llum.
            near = np.abs(v) <= np.tan(np.deg2rad(28))*np.abs(u)
            source += np.where(near,np.exp(-.5*((radius-CENTER_KM)/SOURCE_SIGMA_KM)**2),0)
    filtered = fftconvolve(source,kernel,mode="same")
    peak = float(np.max(filtered))
    if not np.isfinite(peak) or peak <= 0:
        raise ValueError("No s'ha pogut projectar el senyal òptic de prova")
    return PEAK_E*np.maximum(filtered,0)/peak


def compare_optical(frames, root, artificial, injected_residual, sign):
    """El fons s'aprèn de les preses intactes; no pot veure la injecció."""
    frame = frames[root]
    r, keep = frame.sector(sign)
    test = keep & (r >= HELD_OUT_KM[0]) & (r < HELD_OUT_KM[1])
    n = int(np.count_nonzero(test))
    if n < 100:
        return {"rejected":"Manca cobertura amb el llindar fixat a GO-17187","pixels":n}
    lit = artificial[test]
    norm = float(np.dot(lit,lit))
    if not norm > 0:
        raise ValueError("El senyal òptic no arriba al suport acceptat")
    u = (r[test]-CENTER_KM)/1000

    def amplitude(residual):
        return float(PEAK_E*np.dot(residual,lit)/norm)

    out = {}
    for degree in (1,2):
        background = np.median([
            np.polynomial.polynomial.polyval(u,train(other,sign,degree))
            for key,other in frames.items() if key != root
        ],axis=0)
        base = amplitude(frame.residual[test]-background)
        with_injection = amplitude(injected_residual[test]-background)
        out[str(degree)] = {"withoutInjectionE":base,"withInjectionE":with_injection,
                            "incrementE":with_injection-base}
    return {"pixels":n,"expectedE":PEAK_E,"byPolynomialDegree":out}
