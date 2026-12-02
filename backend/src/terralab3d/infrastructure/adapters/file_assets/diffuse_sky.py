"""Derivat difús reproduïble del panorama públic ESO/S. Brunier.

No és una nova font de posicions ni una mesura absoluta de radiància. Retira
pics compactes abans de reduir resolució; conserva l'original.
"""
from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageCms
from scipy.ndimage import grey_opening, gaussian_filter

from terralab3d.application.ports.resource_processing import ProcessedResource

DIFFUSE_RESOURCE_ID = "sky.milky_way.diffuse"
DIFFUSE_SOURCE_URL = "https://cdn.eso.org/images/original/eso0932a.tif"
DIFFUSE_PROCESSOR_VERSION = "eso0932a-diffuse-v3"
DIFFUSE_SOURCE_SHA256 = "10f209ab83e1fd89e7fa1ed70277ffc6ed19c43549f04ec637c6806d98aff035"


def remove_stellar_peaks(linear_rgb: np.ndarray) -> np.ndarray:
    """Separació de pics angularment petits, sense generar estructura nova."""
    result = np.empty_like(linear_rgb, dtype=np.float32)
    for channel in range(3):
        background = grey_opening(linear_rgb[..., channel], size=(21, 21), mode=('reflect', 'wrap'))
        result[..., channel] = gaussian_filter(background, sigma=10, mode=('reflect', 'wrap'))
    return np.maximum(result, 0)


class DiffuseSkyPostProcessor:
    def process(self, source_path: Path, output_dir: Path) -> ProcessedResource:
        with Image.open(source_path) as source:
            if source.size != (6000, 3000):
                raise ValueError("El panorama públic ESO ha de tenir 6000 × 3000 píxels")
            profile = source.info.get('icc_profile')
            converted = ImageCms.profileToProfile(source, ImageCms.ImageCmsProfile(io.BytesIO(profile)),
                ImageCms.createProfile('sRGB'), outputMode='RGB') if profile else source.convert('RGB')
            rgb = np.asarray(converted, dtype=np.float32) / 255
        linear = np.where(rgb <= .04045, rgb / 12.92, ((rgb + .055) / 1.055)**2.4)
        diffuse = remove_stellar_peaks(linear)
        # El pedestal fotogràfic no és una segona atmosfera terrestre.
        pedestal=np.quantile(diffuse,.05,axis=(0,1)).astype(np.float32)
        diffuse=np.maximum(diffuse-pedestal,0)
        luminance = diffuse @ np.array([.2126, .7152, .0722], dtype=np.float32)
        normalization = float(np.quantile(luminance, .995))
        if not np.isfinite(normalization) or normalization <= 0:
            raise ValueError("El panorama no conté un fons difús vàlid")
        relative = np.clip(diffuse / normalization, 0, 1)
        encoded = np.where(relative <= .0031308, relative*12.92, 1.055*relative**(1/2.4)-.055)
        image = Image.fromarray(np.rint(encoded*255).astype(np.uint8)).resize((3000, 1500), Image.Resampling.LANCZOS)
        output_dir.mkdir(parents=True, exist_ok=True)
        target = output_dir / f"{DIFFUSE_PROCESSOR_VERSION}.png"
        temporary = target.with_suffix('.tmp')
        image.save(temporary, format='PNG')
        temporary.replace(target)
        metadata = {
            'renderFormat':'png', 'renderWidth':3000, 'renderHeight':1500,
            'coordinateFrame':'GALACTIC', 'projection':'plate-carree/equirectangular',
            'sourceSha256':hashlib.sha256(source_path.read_bytes()).hexdigest(),
            'renderSha256':hashlib.sha256(target.read_bytes()).hexdigest(),
            'processorVersion':DIFFUSE_PROCESSOR_VERSION, 'normalization':normalization,
            'minimumStructureDeg':1.4, 'peakOpeningPixels':21, 'smoothingSigmaPixels':10,
            'sourceColorProfile':'embedded ICC to sRGB' if profile else 'sRGB assumed',
            'absolutePhotometry':False,
            'credit':'ESO/S. Brunier', 'license':'CC BY 4.0',
        }
        manifest=target.with_suffix('.manifest.json')
        staged=manifest.with_suffix('.tmp')
        staged.write_text(json.dumps(metadata,ensure_ascii=False,indent=2),encoding='utf-8')
        staged.replace(manifest)
        return ProcessedResource(target, metadata)
