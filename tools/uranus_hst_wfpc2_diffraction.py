"""Model directe del disc d'Urà convoltat amb una PSF Tiny Tim PC1/F547M."""
from __future__ import annotations

import numpy as np
from scipy.optimize import least_squares
from scipy.signal import fftconvolve


def centered_kernel(pixels):
    """Tiny Tim PC1 posa el centre geomètric a (N//2,N//2) en malles parelles."""
    kernel = np.asarray(pixels,dtype=float)
    if (kernel.ndim!=2 or min(kernel.shape)<3 or not np.isfinite(kernel).all()
            or np.min(kernel)<0 or not np.sum(kernel)>0):
        raise ValueError("PSF no vàlida")
    kernel = kernel[1-kernel.shape[0]%2:,1-kernel.shape[1]%2:]
    return kernel/np.sum(kernel)


def disc_basis(east, north, equatorial_radius, polar_radius, pole_position_deg):
    """Disc oblat amb base llisa positiva i integració de píxel al limbe."""
    position = np.deg2rad(pole_position_deg)
    x = (east*np.cos(position)-north*np.sin(position))/equatorial_radius
    y = (east*np.sin(position)+north*np.cos(position))/polar_radius
    dyx, dxx = np.gradient(x)
    dyy, dxy = np.gradient(y)
    basis = np.zeros((4,*x.shape))
    phases = (np.arange(5)+.5)/5-.5
    for a in phases:
        for b in phases:
            px, py = x+a*dxx+b*dyx, y+a*dxy+b*dyy
            r2 = px*px+py*py
            mu = np.sqrt(np.maximum(0,1-r2))
            north_weight = np.clip((py+1)/2,0,1)
            live = (r2<1)
            basis[0] += live*mu*north_weight
            basis[1] += live*mu*(1-north_weight)
            basis[2] += live*(1-mu)*north_weight
            basis[3] += live*(1-mu)*(1-north_weight)
    return basis/len(phases)**2, np.hypot(x,y)


def planet_prediction(counts, quality, basis, normalized_radius, kernel):
    """Ajusta només píxels del disc i no usa les anses per aprendre la predicció."""
    model_basis = np.stack([fftconvolve(layer,kernel,mode="same") for layer in basis])
    train = quality & np.isfinite(counts)&(normalized_radius<.83)
    if np.count_nonzero(train)<120:
        raise ValueError("Massa pocs píxels vàlids del disc per ajustar la difracció")
    expected = model_basis[:,train].T
    values = counts[train]
    level = float(np.median(values))
    if level<=0:
        raise ValueError("No s'ha pogut calibrar l'escala del disc")
    fit = least_squares(lambda p:(expected@p-values)/level,np.full(len(basis),level),
                        bounds=(0.,np.inf),loss="soft_l1",f_scale=.025)
    if not fit.success:
        raise ValueError("No convergeix l'ajust del disc convoltat")
    result = np.tensordot(fit.x,model_basis,axes=1)
    return result, {"discRelativeMedianAbsoluteError":float(np.median(np.abs(result[train]-values))/level),
                    "trainingPixels":int(np.count_nonzero(train))}
