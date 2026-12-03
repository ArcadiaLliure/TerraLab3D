"""Sèrie de preses: variància, saturació, independència i persistència."""
import asyncio
import math
from dataclasses import replace

import pytest

from terralab3d.application.observation_coordinator import ObservationCoordinator
from terralab3d.domain.imaging.calculations import ReferenceCameraModel, StackedCameraModel
from terralab3d.domain.imaging.models import PhotographicLimitingMagnitudeInputs
from terralab3d.domain.optics.calculations import OpticalValidationError
from terralab3d.infrastructure.adapters.persistence.adapter import AtomicTextPreferencesAdapter


BASE = PhotographicLimitingMagnitudeInputs(250,4,100,20,.2,7.6)


def test_una_presa_conserva_el_model_de_captura():
    old=ReferenceCameraModel().compute(BASE);new=StackedCameraModel().compute(BASE)
    for key in ('estimated_limit_magnitude','zero_magnitude_electrons','sky_electrons_per_pixel'):
        assert getattr(new,key)==pytest.approx(getattr(old,key))


def test_mitjana_redueix_soroll_sense_multiplicar_fons():
    one=StackedCameraModel().compute(BASE)
    stack=StackedCameraModel().compute(replace(BASE,frame_count=16))
    assert stack.integration_seconds==320
    assert stack.sky_electrons_per_pixel==one.sky_electrons_per_pixel
    assert stack.zero_magnitude_electrons==one.zero_magnitude_electrons
    assert stack.background_noise_electrons==pytest.approx(one.background_noise_electrons/4)
    assert stack.sensor_saturation_electrons==one.sensor_saturation_electrons
    assert stack.estimated_limit_magnitude>one.estimated_limit_magnitude


def test_lectura_per_presa_i_iso_no_inventa_fotons():
    model=StackedCameraModel()
    stack=model.compute(replace(BASE,frame_count=6))
    long=model.compute(replace(BASE,exposure_seconds=120))
    assert long.integration_seconds==stack.integration_seconds
    assert long.estimated_limit_magnitude>=stack.estimated_limit_magnitude
    iso=model.compute(replace(BASE,iso=3200))
    assert iso.zero_magnitude_electrons==stack.zero_magnitude_electrons
    assert iso.sensor_saturation_electrons==pytest.approx(50000/32)


@pytest.mark.parametrize('count',[0,-1,1.5,True,float('nan')])
def test_rebutja_nombre_de_preses_invalid(count):
    with pytest.raises(OpticalValidationError):StackedCameraModel().compute(replace(BASE,frame_count=count))


def test_telescopi_fotografic_i_preferencies_independents(tmp_path):
    async def publish(_):pass
    async def exercise():
        prefs=AtomicTextPreferencesAdapter(tmp_path)
        coordinator=ObservationCoordinator(prefs,publish)
        await coordinator.configure_camera({'selectedProfileId':'camera:canon-90d','frameCount':9,'exposureSeconds':20})
        await coordinator.configure_telescope({'observationKind':'photographic','focalLengthMm':800,'apertureDiameterMm':100,
            'photography':{'frameCount':16,'exposureSeconds':10,'autoDevelop':True}})
        await coordinator.set_mode('telescope')
        snapshot=coordinator.snapshot
        assert snapshot.field.shape.value=='rectangle'
        assert snapshot.telescope.photography.f_number==8
        assert snapshot.photographic_preview.integration_seconds==160
        assert snapshot.camera.frame_count==9
        restored=ObservationCoordinator(prefs,publish)
        assert restored.snapshot.camera.frame_count==9
        assert restored.snapshot.telescope.photography.frame_count==16
        await restored.set_mode('telescope')
        assert math.isfinite(restored.snapshot.photographic_preview.estimated_limit_magnitude)
        await restored.configure_telescope({'observationKind':'visual'})
        assert restored.snapshot.photographic_preview is None
        assert restored.snapshot.field.shape.value=='circle'
    asyncio.run(exercise())
