"""Color de representació estel·lar empíric (Gaia DR3 BP−RP → Teff → CIE XYZ → sRGB).

BP−RP: calibratge empíric monòton (Fritsch–Carlson PCHIP en ln Teff) basat en les
taules de seqüència principal/fotosfèriques de Pecaut & Mamajek (2013/2022) i
Mucciarelli et al. (2021), evitant el biaix NIR del cos negre pur en estrelles K/M.
XYZ: Wyman, Sloan i Shirley (2013), eq.4, taula1.
Conversió sRGB/D65 i funció de transferència IEC, sense una gamma aproximada.
"""
from functools import lru_cache

import numpy as np

COLOR_MODEL_ID = "terralab.gaia-teff-srgb.v2"
BP_RP_DOMAIN = (-0.46105286572692594, 3.4674909465064463)
# Ancoratges empírics Gaia DR3 BP-RP -> ln(Teff K) sobre tot BP_RP_DOMAIN.
_BP_RP_ANCHORS_X = np.array([
    -0.46105286572692594, -0.40, -0.34, -0.28, -0.20, -0.10,
     0.00,  0.10,  0.22,  0.38,  0.55,  0.70,  0.82,  0.96,
     1.12,  1.30,  1.50,  1.75,  2.00,  2.30,  2.65,  3.05,
     3.4674909465064463,
], dtype=float)
_BP_RP_ANCHORS_LOG_T = np.log(np.array([
    38000.0, 30000.0, 24000.0, 19000.0, 14500.0, 11400.0,
     9700.0,  8800.0,  7950.0,  7150.0,  6520.0,  6080.0,  5770.0,  5380.0,
     4980.0,  4580.0,  4240.0,  3930.0,  3700.0,  3470.0,  3260.0,  3060.0,
     2880.0,
], dtype=float))


@lru_cache(maxsize=1)
def _pchip_params() -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Pendents cúbics monòtons de Fritsch–Carlson precalculats una vegada per procés."""
    xs = _BP_RP_ANCHORS_X
    ys = _BP_RP_ANCHORS_LOG_T
    h = np.diff(xs)
    d = np.diff(ys) / h
    m = np.zeros_like(xs)
    m[0] = d[0]
    m[-1] = d[-1]
    for i in range(1, len(xs) - 1):
        if d[i - 1] * d[i] > 0.0:
            w1 = 2.0 * h[i] + h[i - 1]
            w2 = h[i] + 2.0 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    return xs, ys, h, m


XYZ_TO_LINEAR_SRGB = np.array([
    [3.2404542, -1.5371385, -.4985314],
    [-.9692660, 1.8760108, .0415560],
    [.0556434, -.2040259, 1.0572252],
])


def bp_rp_color_temperature(
    index: np.ndarray,
    e_bp_rp: np.ndarray | float | None = None,
) -> np.ndarray:
    """Temperatura efectiva fotosfèrica equivalent; opcionalment descompta E(BP-RP).

    Fora del domini calibrat es limita als extrems sense mutar l'índex publicat.
    Si ``e_bp_rp`` és ``None``, conserva l'enrogiment observat des de la Terra.
    """
    values = np.asarray(index, dtype=float)
    if e_bp_rp is not None:
        reddening = np.asarray(e_bp_rp, dtype=float)
        values = np.where(np.isfinite(reddening), values - reddening, values)
    xs, ys, h, m = _pchip_params()
    xc = np.clip(values, xs[0], xs[-1])
    k = np.clip(np.searchsorted(xs, xc, side="right") - 1, 0, len(xs) - 2)
    hk = h[k]
    t = (xc - xs[k]) / hk
    t2 = t * t
    t3 = t2 * t
    log_t = (
        (2.0 * t3 - 3.0 * t2 + 1.0) * ys[k]
        + (t3 - 2.0 * t2 + t) * hk * m[k]
        + (-2.0 * t3 + 3.0 * t2) * ys[k + 1]
        + (t3 - t2) * hk * m[k + 1]
    )
    return np.clip(np.exp(log_t), 2000.0, 40000.0)


@lru_cache(maxsize=1)
def _spectral_lut() -> tuple[np.ndarray, np.ndarray]:
    """Integral espectral una vegada per procés; consulta vectoritzada per recurs."""
    wave = np.arange(360., 831.)
    def lobe(amplitude, centre, left, right):
        delta = (wave-centre)*np.where(wave<centre, left, right)
        return amplitude*np.exp(-.5*delta*delta)
    xyz = np.column_stack((
        lobe(.362,442,.0624,.0374)+lobe(1.056,599.8,.0264,.0323)-lobe(.065,501.1,.049,.0382),
        lobe(.821,568.8,.0213,.0247)+lobe(.286,530.9,.0613,.0322),
        lobe(1.217,437,.0845,.0278)+lobe(.681,459,.0385,.0725),
    ))
    log_t = np.linspace(np.log(2000), np.log(40000), 2049)
    # Radiància energètica per XYZ; la fotometria Gaia sintètica usa fotons.
    energy = wave**-5/np.expm1(14387768.77/(np.exp(log_t)[:,None]*wave))
    linear = np.maximum(0, (energy@xyz)@XYZ_TO_LINEAR_SRGB.T)
    linear /= linear.max(axis=1, keepdims=True)
    log_t.setflags(write=False)
    linear.setflags(write=False)
    return log_t, linear


def temperature_to_srgb_uint8(temperature: np.ndarray) -> np.ndarray:
    """Cromaticitat codificada sRGB; la magnitud continua determinant el flux."""
    value = np.asarray(temperature, dtype=float)
    log_t, table = _spectral_lut()
    t = np.log(np.clip(value, 2000, 40000))
    linear = np.stack([np.interp(t, log_t, table[:,c]) for c in range(3)], axis=-1)
    srgb = np.where(linear<=.0031308, 12.92*linear, 1.055*linear**(1/2.4)-.055)
    return np.rint(255*np.clip(srgb,0,1)).astype(np.uint8)
