"""Semàntica de les nou classes i controls, independent del render."""
from types import SimpleNamespace

import pytest

from terralab3d.domain.sky_background.sky_environment import SkyEnvironmentComposer


def sun(altitude):
    return SimpleNamespace(horizontal=SimpleNamespace(altitude_deg=altitude,azimuth_deg=130),direction_enu=(0.,1.,0.))


@pytest.mark.parametrize("bortle",range(1,10))
def test_classes_preserven_limit_i_referencia_de_contrast(bortle):
    composer=SkyEnvironmentComposer();composer.bortle_value=bortle
    snapshot=composer.compose(sun(-30),1)
    visibility=snapshot.visibility
    assert visibility.zenith_magnitude_limit==pytest.approx(7.6-.5*(bortle-1))
    assert visibility.display_reference_magnitude==pytest.approx(visibility.zenith_magnitude_limit-1.8)
    assert visibility.twilight_suppression==0
    assert snapshot.to_dict()["visibility"]["displayReferenceMagnitude"]==visibility.display_reference_magnitude


def test_desactivar_atmosfera_retir_extincio_i_crepuscle_sense_canviar_bortle():
    composer=SkyEnvironmentComposer();composer.bortle_value=4
    active=composer.compose(sun(-5),1)
    composer.atmosphere_enabled=False
    disabled=composer.compose(sun(-5),2)
    assert active.visibility.extinction_coefficient>0 and active.visibility.twilight_suppression>0
    assert disabled.visibility.extinction_coefficient==disabled.visibility.twilight_suppression==0
    assert disabled.visibility.zenith_magnitude_limit==active.visibility.zenith_magnitude_limit
    assert disabled.visibility.display_reference_magnitude==active.visibility.display_reference_magnitude


def test_contaminacio_desactivada_recupera_cel_fosc_i_bortle_1_no_te_penalitzacio_artificial():
    composer=SkyEnvironmentComposer();composer.bortle_value=9
    urban=composer.compose(sun(-30),1)
    composer.light_pollution_enabled=False
    disabled=composer.compose(sun(-30),2)
    composer.light_pollution_enabled=True;composer.bortle_value=1
    dark=composer.compose(sun(-30),3)
    assert urban.visibility.zenith_magnitude_limit < disabled.visibility.zenith_magnitude_limit
    assert disabled.visibility==dark.visibility
