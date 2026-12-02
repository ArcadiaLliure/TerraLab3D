"""Referència independent: quadratura del pou i mostreig estadístic de captures."""
import math
from dataclasses import replace

import numpy as np
import pytest
from terralab3d.domain.imaging.calculations import StackedCameraModel
from terralab3d.domain.imaging.models import PhotographicLimitingMagnitudeInputs


def test_quadratura_numpy_del_retall_del_pou_abans_de_reescalar():
    radius=np.linspace(0,15,100001)
    for cap in (.2,.7):
        for peak in (.05,.4,4):
            numerical=np.trapezoid(2*np.pi*radius*np.minimum(peak*np.exp(-radius**2/2),cap),radius)
            analytic=2*math.pi*(peak if peak<=cap else cap*(1+math.log(peak/cap)))
            assert numerical==pytest.approx(analytic,rel=.00001)


def test_monte_carlo_senyal_i_variancia_de_la_mitjana():
    model=StackedCameraModel()
    inputs=PhotographicLimitingMagnitudeInputs(250,4,100,20,.2,7.6)
    rng=np.random.default_rng(1901)
    for count in (1,16):
        photo=model.compute(replace(inputs,frame_count=count))
        # Cada lectura és independent. No es multiplica el fons de la mitjana.
        samples=rng.poisson(photo.sky_electrons_per_pixel,(80000,count))+rng.normal(0,4,(80000,count))
        means=samples.mean(axis=1)
        assert means.mean()==pytest.approx(photo.sky_electrons_per_pixel,rel=.01)
        assert means.std()==pytest.approx(photo.background_noise_electrons,rel=.01)


def test_triangle_fotografic_sense_fotons_iso_i_amb_retall_per_presa():
    inputs=PhotographicLimitingMagnitudeInputs(250,4,100,20,.2,7.6)
    model=StackedCameraModel();base=model.compute(inputs)
    aperture=model.compute(replace(inputs,f_number=4/math.sqrt(2)))
    time=model.compute(replace(inputs,exposure_seconds=40))
    iso=model.compute(replace(inputs,iso=200))
    for brighter in (aperture,time):
        assert brighter.zero_magnitude_electrons==pytest.approx(2*base.zero_magnitude_electrons)
    assert iso.zero_magnitude_electrons==base.zero_magnitude_electrons
    assert iso.sensor_saturation_electrons==base.sensor_saturation_electrons/2
    assert model.compute(replace(inputs,frame_count=100)).sensor_saturation_electrons==base.sensor_saturation_electrons
