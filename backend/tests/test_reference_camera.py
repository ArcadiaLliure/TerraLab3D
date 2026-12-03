"""Relacions físiques i contracte de l'exposició única de referència."""
from dataclasses import replace
import json
import math
from pathlib import Path

import jsonschema
import pytest

from terralab3d.application.observation_coordinator import ObservationCoordinator
from terralab3d.domain.imaging.calculations import ReferenceCameraModel
from terralab3d.domain.imaging.models import PhotographicLimitingMagnitudeInputs
from terralab3d.domain.optics.calculations import OpticalValidationError
from terralab3d.infrastructure.adapters.persistence.adapter import AtomicTextPreferencesAdapter

BASE = PhotographicLimitingMagnitudeInputs(250,4,200,50,.25,7.6)
MODEL = ReferenceCameraModel()


def test_iso_no_crea_fotons_ni_deteccions():
    low = MODEL.compute(BASE)
    high = MODEL.compute(replace(BASE,iso=1600))
    assert high.zero_magnitude_electrons == low.zero_magnitude_electrons
    assert high.estimated_limit_magnitude == low.estimated_limit_magnitude
    assert high.digital_gain == 8*low.digital_gain


def test_flux_temps_obertura_transmissio_i_pogson():
    base = MODEL.compute(BASE)
    assert MODEL.compute(replace(BASE,exposure_seconds=100)).zero_magnitude_electrons == pytest.approx(2*base.zero_magnitude_electrons)
    assert MODEL.compute(replace(BASE,f_number=8)).zero_magnitude_electrons == pytest.approx(base.zero_magnitude_electrons/4)
    assert MODEL.compute(replace(BASE,optical_transmission=.4)).zero_magnitude_electrons == pytest.approx(base.zero_magnitude_electrons/2)
    assert (10**(-.4*7)/10**(-.4*12)) == pytest.approx(100)
    # Comprovació dimensional independent: 62,5 mm d'obertura, 50 s i V=0.
    expected=9.71e7*88*math.pi*(.0625/2)**2*50*.8*10**(-.4*.25)*.5
    assert base.zero_magnitude_electrons == pytest.approx(expected)


def test_llindar_snr_cinc_i_soroll_del_cel():
    base=MODEL.compute(BASE)
    signal=base.zero_magnitude_electrons*10**(-.4*base.estimated_limit_magnitude)
    variance=signal+4*math.pi*base.psf_sigma_pixels**2*(base.sky_electrons_per_pixel+base.read_noise_electrons**2)
    assert signal/math.sqrt(variance) == pytest.approx(5)
    urban=MODEL.compute(replace(BASE,eye_limit_magnitude=3.0))
    assert urban.sky_electrons_per_pixel > base.sky_electrons_per_pixel
    assert urban.estimated_limit_magnitude < base.estimated_limit_magnitude
    vacuum=MODEL.compute(replace(BASE,sky_background_enabled=False))
    assert vacuum.sky_electrons_per_pixel == pytest.approx(1)  # corrent fosc


def test_sense_seguiment_preserva_consulta_i_redueix_snr():
    tracked=MODEL.compute(BASE)
    fixed=MODEL.compute(replace(BASE,tracking_enabled=False))
    assert fixed.estimated_limit_magnitude < tracked.estimated_limit_magnitude
    assert fixed.query_limit_magnitude == tracked.query_limit_magnitude
    assert fixed.zero_magnitude_electrons == tracked.zero_magnitude_electrons


@pytest.mark.parametrize('field,value',[('iso',0),('exposure_seconds',float('nan')),('pixel_pitch_um',-1),('optical_transmission',1.1)])
def test_entrades_invalides(field,value):
    with pytest.raises(OpticalValidationError):
        MODEL.compute(replace(BASE,**{field:value}))


def test_snapshot_real_compleix_esquema(tmp_path):
    import asyncio
    messages=[]
    async def publish(payload): messages.append(payload)
    async def exercise():
        coordinator=ObservationCoordinator(AtomicTextPreferencesAdapter(tmp_path),publish)
        with pytest.raises(OpticalValidationError):
            coordinator.deep_query_radius(float('nan'))
        await coordinator.set_mode('camera')
        payload=messages[-1]
        schema=json.loads((Path(__file__).parents[2]/'contracts/schemas/observation-state.schema.json').read_text(encoding='utf-8'))
        jsonschema.validate(payload,schema)
        assert payload['photographicPreview']['modelId']=='terralab.reference-camera.v3'
        await coordinator.update_environment(0,7.6,False)
        assert coordinator.snapshot.photographic_preview.sky_electrons_per_pixel == pytest.approx(.04)
    asyncio.run(exercise())


def test_cobertura_del_con_conserva_el_marge_en_camps_estrets(tmp_path):
    import asyncio
    async def publish(_): pass
    async def exercise():
        coordinator=ObservationCoordinator(AtomicTextPreferencesAdapter(tmp_path),publish)
        await coordinator.set_mode('camera')
        await coordinator.configure_camera({'focalLengthMm':10000})
        radius=coordinator.snapshot.field.diagonal_deg*.55
        assert coordinator.deep_query_radius(1) == pytest.approx(radius+.04)
        assert coordinator.deep_query_radius(1)>radius
    asyncio.run(exercise())
