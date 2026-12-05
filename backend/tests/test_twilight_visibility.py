"""Llum solar i magnitud d'actors astronòmics: regles de recomanació."""
from terralab3d.domain.visibility.twilight import apparent_body_magnitude_v, passes_solar_contrast


def test_crepuscle_civil_permet_venus_i_jupiter_brillants_pero_no_una_estrella_feble():
    assert passes_solar_contrast(-3, 35, -4.1, body_id="venus", solar_elongation_deg=36)
    assert passes_solar_contrast(-3, 45, -2.6, body_id="jupiter", solar_elongation_deg=90)
    assert not passes_solar_contrast(-3, 35, -4.1, body_id="venus", solar_elongation_deg=12)
    assert not passes_solar_contrast(-3, 2, -2.1, body_id="jupiter", solar_elongation_deg=90)
    assert not passes_solar_contrast(-3, 35, 5.879)
    assert not passes_solar_contrast(0, 60, -4.1, body_id="venus", solar_elongation_deg=36)


def test_laltura_i_la_magnitud_son_determinants_al_crepuscle_nautic():
    assert passes_solar_contrast(-10, 55, 2.0)
    assert not passes_solar_contrast(-10, 7, 2.0)
    assert not passes_solar_contrast(-10, 55, 4.5)
    assert not passes_solar_contrast(-10, 55, None)
    # El criteri solar no imposa un límit de magnitud a la nit astronòmica.
    assert passes_solar_contrast(-18, 30, None)


def test_magnitud_movent_usa_distancia_topocentrica_i_fase():
    v = apparent_body_magnitude_v("venus", (1, 0, 0), 100e6, (0.8, 0.6, 0), 149.6e6)
    assert v is not None and -6 < v < -2
