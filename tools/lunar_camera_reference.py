#!/usr/bin/env python3
"""Genera escenaris de prova lunar a partir del detector V3 de producció."""

import json
from dataclasses import asdict
from terralab3d.domain.imaging.calculations import StackedCameraModel
from terralab3d.domain.imaging.models import PhotographicLimitingMagnitudeInputs
configs = [('curta',11,100,.01,1,False), ('curta-auto',11,100,.01,1,True), ('doble',11,100,.02,1,False),
 ('llarga',1.8,6200,30,1,False), ('apilat',1.8,6200,30,90,True), ('apilat-curt',11,100,.01,90,False),
 ('revelat-80',22,100,.0125,80,True), ('sense-revelat-80',22,100,.0125,80,False)]
def camel(key):
 a,*b=key.split('_')
 return a+''.join(x[:1].upper()+x[1:] for x in b)
out={}
for name,f,iso,seconds,n,auto in configs:
 raw=StackedCameraModel().compute(PhotographicLimitingMagnitudeInputs(550.55,f,iso,seconds,.2,6.1,frame_count=n,auto_develop=auto))
 out[name]=dict(mode='camera', camera=dict(fNumber=f,trackingEnabled=True,frameRotationDeg=0),field=dict(widthDeg=2.46,heightDeg=1.63),
 photographicPreview={camel(k):v for k,v in asdict(raw).items()})
print(json.dumps(out))
