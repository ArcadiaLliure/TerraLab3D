"""Oracle independent: bandes Gaia originals i taula CIE de John Walker.

No baixa dades. Entrades locals de recerca; només publica mesures del model,
mai les bandes, el programa de referència ni registres dels catàlegs.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import zipfile

import numpy as np

from terralab3d.domain.stars.stellar_color import (
    bp_rp_color_temperature, temperature_to_srgb_uint8,
)


def reference(passbands: Path, cie_source: Path):
    with zipfile.ZipFile(passbands) as archive:
        bands = np.loadtxt(io.BytesIO(archive.read('GaiaEDR3_passbands_zeropoints_version2/passband.dat')))
    wave = bands[:,0]
    response = np.where(bands[:,[3,5]]<2, bands[:,[3,5]], 0)
    temperatures = np.geomspace(2000,40000,4001)
    # Comptatge de fotons per les bandes publicades, abans del punt zero Vega.
    photons = wave**-4/np.expm1(14387768.77/(temperatures[:,None]*wave))
    flux = photons@response
    index = -2.5*np.log10(flux[:,0]/flux[:,1])+(25.3385422158-24.7478955012)
    fit_error = np.max(np.abs(bp_rp_color_temperature(index)/temperatures-1))
    # Taula independent de 81 mostres CIE a 5nm (programa en domini públic).
    text = cie_source.read_text()
    table_text = text[text.index('static double cie_colour_match'):]
    table_text = table_text[:table_text.index('};')]
    cie = np.array([[float(v) for v in group.split(',')] for group in re.findall(r'\{\s*([\d.,\s]+)\}',table_text)])
    assert cie.shape==(81,3)
    wavelengths = np.arange(380.,781.,5.)
    # Matriu obtinguda independentment de les primàries i blanc sRGB/D65.
    primaries=np.array([[.64/.33,.30/.60,.15/.06],[1,1,1],[.03/.33,.10/.60,.79/.06]])
    white=np.array([.3127/.3290,1,(1-.3127-.3290)/.3290])
    matrix=np.linalg.inv(primaries@np.diag(np.linalg.solve(primaries,white)))
    samples=[]
    for t in [2000,2700,3300,4100,5300,5778,6500,7500,10000,15000,25000,40000]:
        power=wavelengths**-5/np.expm1(14387768.77/(wavelengths*t))
        xyz=power@cie
        rgb=matrix@xyz
        rgb=np.maximum(rgb,0);rgb/=rgb.max()
        srgb=np.where(rgb<=.0031308,12.92*rgb,1.055*rgb**(1/2.4)-.055)
        expected=np.rint(srgb*255).astype(int)
        actual=temperature_to_srgb_uint8(t).astype(int)
        samples.append(dict(temperature=t,referenceSrgb=expected.tolist(),actualSrgb=actual.tolist(),
                            maxChannelError=int(np.abs(actual-expected).max())))
    result=dict(passbandsSha256=hashlib.sha256(passbands.read_bytes()).hexdigest(),
                cieSourceSha256=hashlib.sha256(cie_source.read_bytes()).hexdigest(),
                fittedDomain=[float(index.min()),float(index.max())],
                fittedCoefficients=np.polynomial.Chebyshev.fit(index,np.log(temperatures),16).coef.tolist(),
                maxTemperatureRelativeError=float(fit_error),samples=samples,
                maxSrgbError=max(row['maxChannelError'] for row in samples))
    assert fit_error<.001
    assert result['maxSrgbError']<=3
    return result


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('passbands',type=Path)
    parser.add_argument('cie_source',type=Path)
    parser.add_argument('output',type=Path)
    args=parser.parse_args()
    result=reference(args.passbands,args.cie_source)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
    print(json.dumps(result,ensure_ascii=False))
