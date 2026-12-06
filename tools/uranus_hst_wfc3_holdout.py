"""Prova predictiva del fons en preses reservades, mai dins dels anells."""
from __future__ import annotations

import warnings

import numpy as np

from uranus_hst_wfpc2_registration import registrations, sample


def predict(frames, prepared, target_id):
    """Mediana de dues o més preses no objectiu, en els dos registres."""
    target = frames[target_id]
    actual, valid = prepared[target_id]
    y,x = np.nonzero(valid)
    keep = (x%4==0)&(y%4==0)
    x,y = x[keep],y[keep]
    all_detector,all_sky = [],[]
    for key,other in frames.items():
        if key == target_id:
            continue
        fixed,registered = registrations(target,other,x,y)
        for out, coords in ((all_detector,fixed),(all_sky,registered)):
            value, okay = sample(*prepared[key],coords)
            out.append(np.where(okay,value,np.nan))
    if len(all_detector)<2:
        raise ValueError("Calen dos testimonis independents de la presa reservada")
    a,b = np.stack(all_detector),np.stack(all_sky)
    common = (np.sum(np.isfinite(a),axis=0)>=2)&(np.sum(np.isfinite(b),axis=0)>=2)
    if np.count_nonzero(common)<48:
        return {"rejected":"Manca cobertura comuna per contrastar els dos models",
                "commonBlocks":int(np.count_nonzero(common))}
    with warnings.catch_warnings():
        # Sobre la selecció comuna hi ha com a mínim dues mostres finites.
        warnings.simplefilter("error", RuntimeWarning)
        predict_detector = np.nanmedian(a[:,common],axis=0)
        predict_sky = np.nanmedian(b[:,common],axis=0)
    target_residual = actual[y[common],x[common]]

    def score(candidate):
        error = np.abs(target_residual-candidate)
        return {"medianAbsElectrons":float(np.median(error)),
                "p90AbsElectrons":float(np.percentile(error,90)),
                "medianSignedElectrons":float(np.median(target_residual-candidate))}
    return {"commonBlocks":int(np.count_nonzero(common)), "noTemplate":score(0),
            "detector":score(predict_detector),"sky":score(predict_sky)}
