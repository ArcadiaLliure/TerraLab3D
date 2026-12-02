"""Models de profunditat V1 històric i d'exposició única de referència V2."""

from __future__ import annotations

import math
from dataclasses import replace

from terralab3d.domain.imaging.models import PhotographicLimitingMagnitudeInputs
from terralab3d.domain.optics.calculations import OpticalValidationError
from terralab3d.domain.optics.models import PhotographicPreview


class PhotographicLimitingMagnitudeModelV1:
    MODEL_ID = "terralab.photographic-limiting-magnitude.v1"

    def compute(self, values: PhotographicLimitingMagnitudeInputs) -> PhotographicPreview:
        focal = self._positive("focalLengthMm", values.focal_length_mm)
        f_number = self._positive("fNumber", values.f_number)
        iso = self._positive("iso", values.iso)
        exposure = self._positive("exposureSeconds", values.exposure_seconds)
        atmosphere_loss = float(values.atmospheric_loss_magnitude)
        eye_limit = float(values.eye_limit_magnitude)
        if not math.isfinite(atmosphere_loss) or atmosphere_loss < 0.0:
            raise OpticalValidationError("atmosphericLossMagnitude", "la pèrdua atmosfèrica ha de ser finita i no negativa")
        if not math.isfinite(eye_limit):
            raise OpticalValidationError("eyeLimitMagnitude", "la magnitud visual ha de ser finita")
        optics = 1.0 if values.optical_transmission is None else float(values.optical_transmission)
        if not math.isfinite(optics) or not 0.0 < optics <= 1.0:
            raise OpticalValidationError("opticalTransmission", "la transmissió òptica ha d'estar dins (0, 1]")

        aperture = focal / f_number
        atmosphere = 10.0 ** (-0.4 * atmosphere_loss)
        total_transmission = optics * atmosphere
        captured_photon_index = aperture**2 * exposure * total_transmission
        iso_gain = self._iso_detection_gain(iso)
        short_penalty = 0.0 if exposure >= 5.0 else 1.6 * math.log10(5.0 / exposure)
        sky_penalty = max(0.0, 7.6 - eye_limit)
        raw = (
            3.4
            + 2.5 * math.log10(aperture**2)
            + 1.25 * math.log10(exposure)
            + iso_gain
            + 2.5 * math.log10(total_transmission)
            - short_penalty
        )
        estimated = max(-12.0, min(22.0, raw - sky_penalty))
        return PhotographicPreview(
            model_id=self.MODEL_ID,
            estimated_limit_magnitude=estimated,
            captured_photon_index=captured_photon_index,
            iso_detection_gain_magnitude=iso_gain,
            atmospheric_transmission=atmosphere,
            total_transmission=total_transmission,
            short_exposure_penalty_magnitude=short_penalty,
            sky_penalty_magnitude=sky_penalty,
        )

    @staticmethod
    def _positive(field: str, value: float) -> float:
        number = float(value)
        if not math.isfinite(number) or number <= 0.0:
            raise OpticalValidationError(field, f"{field} ha de ser finit i estrictament positiu")
        return number

    @staticmethod
    def _iso_detection_gain(iso: float) -> float:
        if iso <= 100.0:
            return 1.25 * math.log10(iso)
        stops = math.log2(iso / 100.0)
        effective_stops = min(stops, 3.0) + 0.25 * max(0.0, stops - 3.0)
        return 2.5 + 1.25 * math.log10(2.0) * effective_stops


class ReferenceCameraModel:
    """Exposició única en V, amb detector explícit de referència, sense apilat.

    Flux V=0: 9,71·10⁷ fotons/s/nm/m² (ESO/NOAO), banda de 88 nm.
    QE 50%, soroll de lectura 4 e⁻, pou 50.000 e⁻, corrent fosc
    0,02 e⁻/píxel/s i PSF mínima FWHM=2 píxels són hipòtesis, no
    especificacions de la càmera de l'usuari. ISO només modifica el guany.
    """
    MODEL_ID = "terralab.reference-camera.v2"

    def compute(self, values: PhotographicLimitingMagnitudeInputs) -> PhotographicPreview:
        positive = PhotographicLimitingMagnitudeModelV1._positive
        focal = positive("focalLengthMm",values.focal_length_mm)
        f_number = positive("fNumber",values.f_number)
        iso = positive("iso",values.iso)
        exposure = positive("exposureSeconds",values.exposure_seconds)
        pitch = positive("pixelPitchUm",values.pixel_pitch_um)
        loss = float(values.atmospheric_loss_magnitude)
        if not math.isfinite(loss) or loss < 0 or not math.isfinite(values.eye_limit_magnitude):
            raise OpticalValidationError("atmosphericLossMagnitude","pèrdua o límit visual no vàlids")
        optics = .8 if values.optical_transmission is None else float(values.optical_transmission)
        if not math.isfinite(optics) or not 0 < optics <= 1:
            raise OpticalValidationError("opticalTransmission","la transmissió òptica ha d'estar dins (0, 1]")
        atmosphere = 10**(-.4*loss)
        transmission = atmosphere*optics
        area = math.pi*(focal/f_number/1000)**2/4
        zero = 9.71e7*88*area*exposure*transmission*.5
        scale = 206.264806*pitch/focal
        sigma = math.hypot(2/2.35482,3/2.35482/scale)
        sky_penalty = max(0.,7.6-values.eye_limit_magnitude)
        # Cel de referència, lligat a la penalització vigent; no recalibra VIIRS.
        sky = (zero*10**(-.4*(21.8-sky_penalty))*scale**2 if values.sky_background_enabled else 0.) + .02*exposure
        def limit(trail_pixels):
            noise_pixels = 4*math.pi*sigma*sigma + 2*sigma*trail_pixels
            noise = noise_pixels*(sky+4**2)
            signal = .5*(25+math.sqrt(625+100*noise))  # SNR=5
            return -2.5*math.log10(signal/zero)
        tracked = limit(0.)
        estimated = limit(0. if values.tracking_enabled else 15.041067*exposure/scale)
        return PhotographicPreview(
            model_id=self.MODEL_ID,estimated_limit_magnitude=estimated,
            captured_photon_index=zero,iso_detection_gain_magnitude=0.,
            atmospheric_transmission=atmosphere,total_transmission=transmission,
            short_exposure_penalty_magnitude=0.,sky_penalty_magnitude=sky_penalty,
            query_limit_magnitude=tracked,zero_magnitude_electrons=zero,
            sky_electrons_per_pixel=sky,read_noise_electrons=4.,full_well_electrons=50000.,
            digital_gain=iso/100,psf_sigma_pixels=sigma,pixel_scale_arcsec=scale,
            exposure_seconds=exposure,reference_detector=True)


class StackedCameraModel(ReferenceCameraModel):
    """Mitjana de preses equivalents alineades; saturació sempre per subpresa.

    Conserva el detector de referència V2. La geometria d'un perfil comercial
    no converteix les hipòtesis electròniques en una calibració d'aquell model.
    """

    MODEL_ID = "terralab.reference-camera.v3"

    def compute(self, values: PhotographicLimitingMagnitudeInputs) -> PhotographicPreview:
        count = values.frame_count
        if isinstance(count, bool) or not isinstance(count, int) or count < 1:
            raise OpticalValidationError("frameCount", "el nombre de captures ha de ser un enter positiu")
        try:
            total = count * values.exposure_seconds
        except OverflowError as error:
            raise OpticalValidationError("frameCount", "el temps total d'integració ha de ser finit") from error
        if not math.isfinite(total):
            raise OpticalValidationError("frameCount", "el temps total d'integració ha de ser finit")
        single = super().compute(values)
        if not all(math.isfinite(x) and x > 0 for x in (
            single.zero_magnitude_electrons, single.pixel_scale_arcsec, single.digital_gain,
        )):
            raise OpticalValidationError("exposureSeconds", "la captura supera el rang numèric del detector")

        def limit(trail_pixels: float) -> float:
            pixels = 4 * math.pi * single.psf_sigma_pixels**2 + 2 * single.psf_sigma_pixels * trail_pixels
            variance = pixels * (single.sky_electrons_per_pixel + single.read_noise_electrons**2)
            threshold = 25.0 / count
            signal = .5 * (threshold + math.sqrt(threshold**2 + 4 * threshold * variance))
            return -2.5 * math.log10(signal / single.zero_magnitude_electrons)

        trail = 0.0 if values.tracking_enabled else 15.041067 * values.exposure_seconds / single.pixel_scale_arcsec
        return replace(single, model_id=self.MODEL_ID,
            optical_halo_fraction=.0075, optical_halo_scale=3.0,
            optical_halo_outer_fraction=.0025, optical_halo_outer_scale=24.0,
            estimated_limit_magnitude=limit(trail), query_limit_magnitude=limit(0.0),
            frame_count=count, integration_seconds=total, auto_develop=values.auto_develop,
            background_noise_electrons=math.sqrt((single.sky_electrons_per_pixel + single.read_noise_electrons**2) / count),
            sensor_saturation_electrons=min(single.full_well_electrons, single.full_well_electrons / single.digital_gain),
            # Normalització relativa declarada del fons: nivell de referència
            # V=20 mag/arcsec² al percentil 99,5, no radiància ESO mesurada.
            diffuse_reference_electrons_per_pixel=single.zero_magnitude_electrons*1e-8*single.pixel_scale_arcsec**2)
