"""Quadratura independent del perfil òptic de referència, sense dades de catàleg."""
import json
from pathlib import Path
import numpy as np
from terralab3d.domain.imaging.calculations import StackedCameraModel
from terralab3d.domain.imaging.models import PhotographicLimitingMagnitudeInputs

def reference():
    p=StackedCameraModel().compute(PhotographicLimitingMagnitudeInputs(250,4,800,120,.2,6.1))
    h,w,f,v=p.optical_halo_fraction,p.optical_halo_scale,p.optical_halo_outer_fraction,p.optical_halo_outer_scale
    t=np.unique(np.r_[np.linspace(0,64,128001),np.linspace(64,1024,48001),np.linspace(1024,100000,48001)])
    profile=(1-h-f)*np.exp(-t)+(h/w**2)*np.exp(-t/w**2)+(0.8*f/v**2)*(1+t/v**2)**(-1.8)
    weights=np.array([.2126,.7152,.0722])
    def captured(peak,cap,color):
        rgb=np.array(color)/(np.array(color)@weights)
        return float(sum(weight*2*np.pi*np.trapezoid(np.minimum(peak*channel*profile,cap),t)
                         for weight,channel in zip(weights,rgb)))
    return {'method':'NumPy trapezoid, Moffat beta=1.8, t=r²/(2σ²), nonuniform 0..100000',
        'haloFraction':h,'haloScale':w,'outerFraction':f,'outerScale':v,
        'noiseAreaOverGaussianCore':float(1/(2*np.trapezoid(profile*profile,t))),
        'samples':[{'peak':peak,'cap':cap,'color':color,'integral':captured(peak,cap,color)}
            for peak in (.05,.4,4,400) for cap in (.2,.7) for color in ([1,1,1],[.527115,.672443,1],[1,.3,.1])]}

if __name__=='__main__':
    target=Path(__file__).resolve().parents[1]/'docs/evidencies/pas19.1/pleiades/referencia-psf.json'
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_text(json.dumps(reference(),ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
