"""Compara OpenNGC amb l’exhaustiva i el perfil DEM del Montsant (vegeu README.md)."""

import asyncio
import json
import time
from dataclasses import replace
from datetime import timedelta
import numpy as np
from terralab3d.application.horizon_coordinator import HorizonCoordinator
from terralab3d.application.apparent_trajectory import ApparentTrajectorySampler
from terralab3d.application.fixed_sky_visibility import FixedSkyVisibilityQuery, FixedSkyVisibilityRequest
from terralab3d.application.deep_sky_coordinator import DeepSkyCoordinator
from terralab3d.domain.horizon.models import HorizonProfileSettings, HorizonRequest, HorizonQuality
from terralab3d.domain.observer.models import GeoLocation
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.domain.visibility.sidereal_coverage import AzimuthSector
from terralab3d.infrastructure.adapters.dem.adapter import RasterioElevationAdapter
from terralab3d.infrastructure.adapters.dem.crs import PyprojAeqdProjector
from terralab3d.infrastructure.adapters.ngc_catalog.adapter import NgcCatalogAdapter
from mesura_visibilitat_pas31_1 import START, elapsed_ms, peak_rss
async def unused(*args): pass
async def main():
    dem = RasterioElevationAdapter.from_configured_library()
    dem.open()
    horizons = HorizonCoordinator(dem,PyprojAeqdProjector(),unused,unused)
    adapter = NgcCatalogAdapter(None)
    cat = adapter.load_fixed_visibility_catalog()
    coordinator = DeepSkyCoordinator(adapter)
    lat,lon=41.22,.81
    z = dem.elevation(GeoLocation(lat,lon)).elevation_m
    assert z is not None
    data = {"cataleg_sha256":cat.version,"registres":len(cat.objects),"latitud":lat,"longitud":lon,"cota_dem_m":z,"inici_utc":START.isoformat(),"radi_km":15,"pas_azimut_deg":1,"mostres_base":4,"casos":[]}
    try:
        for i,offset in enumerate((0.,250.),1):
            hreq=HorizonRequest(f'dem-{i}',i,i,i,lat,lon,z,offset,HorizonProfileSettings(visible_radius_km=15,angular_step_deg=1),build_terrain_mesh=False)
            horizons.request(hreq)
            await horizons.wait_idle()
            profile=horizons.active_profile
            assert profile is not None and profile.quality is HorizonQuality.REAL, profile
            observer=ScientificObserver(lat,lon,hreq.observer_eye_elevation_m)
            for name,sectors,minutes in (("NO",(AzimuthSector(307,327),),36),("tot",(),12)):
                req=FixedSkyVisibilityRequest(observer,i,START,START+timedelta(minutes=minutes),sectors,sample_count=4)
                row={"sector":name,"minuts":minutes,"offset_m":offset,"qualitat":profile.quality,"fraccio_perfil":profile.resolved_fraction,"relleu_max_deg":float(np.max(profile.horizon_elevation_deg))}
                results={}
                for label,exhaustive in (("indexada",False),("exhaustiva",True),("astronomica",False)):
                    query=FixedSkyVisibilityQuery(ApparentTrajectorySampler(None,horizon_profile=lambda: horizons.active_profile))
                    asked=replace(req,use_terrain_horizon=False) if label=="astronomica" else req
                    t=time.perf_counter()
                    found=await coordinator.query_visibility(query,asked,exhaustive=exhaustive)
                    cold=elapsed_ms(t)
                    t=time.perf_counter()
                    again=await coordinator.query_visibility(query,asked,exhaustive=exhaustive)
                    assert found==again
                    row[label]={"fred_ms":cold,"calent_ms":elapsed_ms(t),"objectes":len(found.objects),"trajectories":found.trajectory_count,"candidats":found.candidate_count,"pic_rss_kib":peak_rss()}
                    results[label]=found.objects
                assert results["exhaustiva"]==results["indexada"], row
                row["franges_identiques"]=True
                data["casos"].append(row)
        assert any(row["indexada"]["objectes"] < row["astronomica"]["objectes"] for row in data["casos"])
        print(json.dumps(data,indent=2))
    finally:
        await horizons.close()
        dem.close()
asyncio.run(main())
