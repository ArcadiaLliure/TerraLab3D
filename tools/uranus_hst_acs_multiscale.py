"""Diagnòstic de la plantilla ACS: pendent de validació fotomètrica independent.

El fons suau s'estima individualment amb píxels fora dels anells. El patró
residual del detector es calcula amb altres visites i només s'interpolen
forats de fins a quatre píxels amb suport local. Vegeu Showalter (2026),
https://doi.org/10.5281/zenodo.18284983, per la separació d'escales.
"""
from __future__ import annotations

import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter

from uranus_hst_acs_stack import outside_bands, supported_median

LOWPASS_SIGMA_PIXELS = 16
MIN_LOWPASS_SUPPORT = .25
MAX_HOLE_DISTANCE_PIXELS = 4


def masked_gaussian(values, mask, sigma, min_weight):
    weights = gaussian_filter(mask.astype(float),sigma,mode="constant")
    sums = gaussian_filter(np.where(mask,values,0.),sigma,mode="constant")
    return np.divide(sums,weights,out=np.full_like(sums,np.nan),where=weights>=min_weight)


def smooth_glare(orbit):
    outside = outside_bands(orbit.radius)
    good = outside & np.isfinite(orbit.i_f) & (orbit.i_f > 0)
    return masked_gaussian(orbit.i_f,good,LOWPASS_SIGMA_PIXELS,MIN_LOWPASS_SUPPORT)


def fill_small_holes(template, max_distance=MAX_HOLE_DISTANCE_PIXELS):
    valid = np.isfinite(template)
    if not valid.any():
        return template.copy()
    nearby = distance_transform_edt(~valid) <= max_distance
    # Amortiment local només per als píxels sense mesura; mai no modifica els altres.
    blend = masked_gaussian(template,valid,2.,.12)
    return np.where(valid,template,np.where(nearby,blend,np.nan))


def multiscale_glare(target, references):
    layers = []
    used = []
    for o in references:
        if o.name == target.name:
            continue
        baseline = smooth_glare(o)
        clean = outside_bands(o.radius) & np.isfinite(o.i_f) & np.isfinite(baseline) & (baseline>0)
        if np.count_nonzero(clean)<4000:
            continue
        residual = np.divide(o.i_f,baseline,out=np.full_like(baseline,np.nan),where=clean)-1
        layers.append(residual)
        used.append(o.name)
    if len(layers)<2:
        raise ValueError("No hi ha dues visites independents per separar el patró del detector")
    template, direct_support = supported_median(layers,2)
    raw = fill_small_holes(template)
    baseline = smooth_glare(target)
    result = baseline*(1+raw)
    return result, direct_support, used
