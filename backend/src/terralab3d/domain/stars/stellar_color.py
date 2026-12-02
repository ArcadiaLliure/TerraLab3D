"""Color de representació d'un continu de Planck; no estima Teff ni un sensor comercial.

BP−RP: ajust propi de fotometria sintètica amb les bandes Gaia EDR3 de Riello+
(2021), punts zero VEGAMAG. XYZ: Wyman, Sloan i Shirley (2013), eq.4, taula1.
Conversió sRGB/D65 i funció de transferència IEC, sense una gamma aproximada.
Les fonts i la regeneració independent consten a les evidències del Pas19.1.
"""
from functools import lru_cache

import numpy as np

COLOR_MODEL_ID = "terralab.planck-srgb.v1"
BP_RP_DOMAIN = (-0.46105286572692594, 3.4674909465064463)
# ln(T), Chebyshev grau16. Ajust propi, 2000–40000 K; no conté registres Gaia.
_BP_RP_LOG_T = np.array([
    8.610309242526696, -1.2676122308904247, .36402623958641933,
    -.1610228448319515, .08528326504415777, -.046549787820823654,
    .02590103856857784, -.01472122163885664, .008552694175703989,
    -.004989269302807625, .002979613006572496, -.0017480410382305672,
    .0010791385046033117, -.0006132832964578281, .0004095718223470598,
    -.00019736340514548702, .00018963197225478628,
])
XYZ_TO_LINEAR_SRGB = np.array([
    [3.2404542, -1.5371385, -.4985314],
    [-.9692660, 1.8760108, .0415560],
    [.0556434, -.2040259, 1.0572252],
])


def bp_rp_color_temperature(index: np.ndarray) -> np.ndarray:
    """Temperatura de COLOR equivalent; conserva l'enrogiment observat.

    Fora del continu representable es limita el color als extrems, sense
    modificar l'índex publicat. No es corregeix l'extinció interestel·lar.
    """
    lo, hi = BP_RP_DOMAIN
    x = 2*(np.clip(np.asarray(index, dtype=float), lo, hi)-lo)/(hi-lo)-1
    return np.clip(np.exp(np.polynomial.chebyshev.chebval(x, _BP_RP_LOG_T)), 2000, 40000)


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
