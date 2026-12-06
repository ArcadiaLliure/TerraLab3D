"""Diagnòstic de pèrdues d'obertura amb les llunes d'Urà als FITS WFPC2 originals.

Una lluna d'extensió finita és una aproximació de la PSF, no una estrella.
La correcció es calcula amb la mateixa finestra i el mateix ajust de fons
que l'extracció de l'ε. No forma part encara de cap calibratge de producció.
"""
from __future__ import annotations

import numpy as np
from scipy.ndimage import gaussian_filter


def moon_stamp(data, mask, approximate_xy):
    """Troba un pic en el veïnat geocèntric verificat amb el registre del disc."""
    if data.shape != mask.shape or len(approximate_xy)!=2:
        raise ValueError("Màscara o posició de lluna no vàlides")
    x, y = np.rint(approximate_xy).astype(int)
    if min(x,y)<19 or x>=data.shape[1]-19 or y>=data.shape[0]-19:
        raise ValueError("Lluna massa a prop de la vora")
    selection = data[y-17:y+18,x-17:x+18].astype(float)
    valid = mask[y-17:y+18,x-17:x+18]
    # Només usem el filtre d'alt pas per detectar el centre. La fotometria
    # opera sobre els recomptes originals i exclou la DQ.
    filtered = gaussian_filter(selection,.6)-gaussian_filter(selection,2.5)
    core = slice(14,21)
    test = np.where(valid[core,core],filtered[core,core],-np.inf)
    dy, dx = map(int,np.unravel_index(np.argmax(test),test.shape))
    bx,by = dx+14,dy+14
    r = 12
    sy,sx = np.ogrid[-r:r+1,-r:r+1]
    roi = selection[by-r:by+r+1,bx-r:bx+r+1].copy()
    keep = valid[by-r:by+r+1,bx-r:bx+r+1].copy()
    sx, sy = np.broadcast_arrays(sx,sy)
    circle = np.hypot(sx,sy)
    annulus = keep & (circle>=9) & (circle<=12)
    if np.count_nonzero(annulus)<120 or not keep[r,r] or not np.isfinite(test[dy,dx]):
        raise ValueError("Mostreig de la lluna insuficient")
    field = np.stack((np.ones_like(sx),sx,sy),axis=-1)
    coeff = np.linalg.lstsq(field[annulus],roi[annulus],rcond=None)[0]
    net = roi-field@coeff
    sigma = 1.4826*np.median(np.abs(net[annulus]-np.median(net[annulus])))
    aperture = (circle<=8)&keep
    signal = np.sum(net[aperture])
    if signal<=0 or net[r,r]<20*max(sigma,np.finfo(float).eps) or np.any(~keep[circle<=2]):
        raise ValueError("La font de PSF no és prou neta o brillant")
    # Una lluna real es registra per separat: no en fem una PSF simètrica
    # ni ajustem el centrament amb píxels de les ales sorolloses.
    center_area = (circle<=2)&keep
    weights = np.where(center_area,np.maximum(net,0),0)
    cx = float(np.sum(sx*weights)/np.sum(weights))
    cy = float(np.sum(sy*weights)/np.sum(weights))
    if max(abs(cx),abs(cy))>.8:
        raise ValueError("Nucli asimètric o contaminat")
    return {"xy":(x+bx-17+cx,y+by-17+cy),"net":np.where(aperture,net,0.),
            "dx":sx-cx,"dy":sy-cy,"noisePerPixel":float(sigma),
            "coreSnr":float(net[r,r]/max(sigma,np.finfo(float).eps)),"flux8":float(signal)}


def slit_recovery(stamp, gradient_xy, half_window):
    """Integral efectiva d'una línia prima quan es resta també el fons local."""
    dx,dy = gradient_xy
    if half_window not in (1000,1500) or not np.isfinite([dx,dy]).all() or np.hypot(dx,dy)<1:
        raise ValueError("Gradient radial o finestra de PSF invàlids")
    # Integra cada píxel amb una quadratura de subpíxels. Un valor a la
    # vora de la finestra no pot entrar-hi o sortir-ne de cop.
    edges = np.arange(-4500.,4501.,500.)
    px_weights = np.zeros(len(edges)-1)
    phases = (np.arange(12)+.5)/12-.5
    for ox in phases:
        for oy in phases:
            rad = dx*(stamp["dx"]+ox)+dy*(stamp["dy"]+oy)
            px_weights += np.histogram(rad,bins=edges,weights=stamp["net"])[0]
    px_weights /= len(phases)**2*stamp["flux8"]
    mid = (edges[:-1]+edges[1:])/2
    # Contribució de les ales a l'ajust lineal de les franges laterals:
    # aquí es treballa en cel·les radials, una aproximació a l'ajust per
    # píxel de la reducció, i per això no corregim mesures automàticament.
    sky = ((mid>-2500)&(mid<-1700))|((mid>1700)&(mid<2700))
    coeff = np.polyfit(mid[sky],px_weights[sky],1)
    net = px_weights-np.polyval(coeff,mid)
    return float(np.sum(net[np.abs(mid)<half_window]))
