"""Contracte del recurs d'anells: interpolació limitada i paquets separats."""
from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
import unittest

from terralab3d.domain.geometry import EquatorialCoordinate, HorizontalCoordinate
from terralab3d.domain.identifiers import CelestialBodyId
from terralab3d.domain.solar_system.models import (
    ApparentBodyState, BodyKind, EphemerisQuality, SolarSystemSnapshot,
)
from terralab3d.domain.solar_system.uranus_rings import FRAME_SHA256, UranusRingModel
from terralab3d.infrastructure.adapters.ephemeris.spice_adapter import SpiceEphemerisAdapter


def fixture():
    # Només dades del banc de proves: no correspon a cap producte científic.
    cell = {"phaseDeg":[0,2],"observerOpeningSine":[.1,.9],"solarOpeningSine":[.1,.9],
            "integralsKm":[1,2,3,4,5,6,7,8]}
    model = {"schema":"terralab.uranus-ring-model.v1","status":"validated","band":"V","version":"fixture",
             "frameSha256":FRAME_SHA256,"primaryProducts":["fixture-a"],"validationProducts":["fixture-b"],
             "components":[{"id":"epsilon","frame":"URING_EPSILON","semiMajorKm":51149,"eccentricity":.0079,
                            "shape":{"innerKm":51124,"outerKm":51174},"cells":[cell]}]}
    return model


class RingModelTest(unittest.TestCase):
    def test_interpolation_only_in_vetted_volume(self):
        component = UranusRingModel.from_dict(fixture()).components[0]
        self.assertAlmostEqual(component.radiance(1,.5,.5)[0]["radialIntegralKm"],4.5)
        self.assertIsNone(component.radiance(2.001,.5,.5))
        self.assertIsNone(component.radiance(1,-.5,.5))
        self.assertIsNone(component.radiance(1,.5,0))
        self.assertIsNone(component.radiance(float("nan"),.5,.5))

    def test_independent_products_and_well_formed_frame(self):
        d = fixture()
        with self.assertRaises(ValueError):
            UranusRingModel.from_dict({**d,"band":"F547M"})
        with self.assertRaises(ValueError):
            UranusRingModel.from_dict({**d,"validationProducts":d["primaryProducts"]})
        d["components"][0]["frame"] = "IAU_URANUS"
        with self.assertRaises(ValueError):
            UranusRingModel.from_dict(d)

    def test_cell_faces_need_same_integrals(self):
        d = fixture()
        prev = d["components"][0]["cells"][0]
        next_ = deepcopy(prev)
        next_["phaseDeg"] = [2,3]
        next_["integralsKm"] = [5,6,7,8,7,8,9,10]
        d["components"][0]["cells"].append(next_)
        m = UranusRingModel.from_dict(d)
        self.assertAlmostEqual(m.components[0].radiance(2,.5,.5)[0]["radialIntegralKm"],6.5)
        next_["integralsKm"][0] += 1
        self.assertIsNone(UranusRingModel.from_dict(d).components[0].radiance(2,.5,.5))

    def test_spice_shape_does_not_replace_planet_and_wire_stamps_observer(self):
        # Matriu PDS i vectors controlats: prova del transport, no de la calibració.
        adapter = SpiceEphemerisAdapter.__new__(SpiceEphemerisAdapter)
        adapter._manager = SimpleNamespace(aberration_policy="LT+S")
        adapter._uranus_rings = UranusRingModel.from_dict(fixture())
        def transform(frame,to,epoch):
            self.assertEqual((frame,to,epoch),("URING_EPSILON","J2000",9500))
            return ((1.,0.,0.),(0.,1.,0.),(0.,0.,1.))
        def vector(body,epoch,frame,abcorr,from_body):
            self.assertEqual((body,epoch,frame,abcorr,from_body),("10",9500,"J2000","LT+S","799"))
            return ((1.732e9,0.,1e9,0.,0.,0.),1.)
        spice = SimpleNamespace(pxform=transform,spkezr=vector)
        at = datetime(2026,7,9,tzinfo=timezone.utc)
        look = (.8660254,0.,.5)
        sample = adapter._uranus_photo_sample(spice,9500,at,transform("URING_EPSILON","J2000",9500),look)
        self.assertEqual(sample.components[0]["id"],"epsilon")
        common = dict(equatorial=EquatorialCoordinate(0,0),horizontal=HorizontalCoordinate(45,180),
                      direction_enu=(0,.7,-.7),distance_km=2e9,angular_radius_deg=.01,
                      illumination_fraction=1,phase_angle_deg=0,apparent_magnitude=5.5,
                      source="fixture",quality=EphemerisQuality.PRECISE)
        body = ApparentBodyState(body_id=CelestialBodyId("uranus"),naif_id=799,kind=BodyKind.PLANET,
                                 uranus_ring_photo=sample,**common)
        sun = ApparentBodyState(body_id=CelestialBodyId("sun"),kind=BodyKind.SUN,**common)
        payload = SolarSystemSnapshot(generation=7,timestamp_utc=at,observer_generation=3,
            source="fixture",quality=EphemerisQuality.PRECISE,sun=sun,moon=None,planets=(body,),compute_ms=0)
        data = payload.to_dict()
        self.assertEqual(data["planets"][0]["uranusRingPhoto"]["observerGeneration"],3)
        self.assertEqual(data["planets"][0]["uranusRingPhoto"]["timestampUtc"], data["timestampUtc"])
        self.assertEqual(data["planets"][0]["apparentMagnitude"],5.5)
        self.assertNotIn("uranusRingPhoto",data["sun"])


class RingSpiceIntegrationTest(unittest.TestCase):
    def test_real_799_pds_frame_round_trip(self):
        import json
        import os
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from terralab3d.domain.solar_system.catalog import SatelliteCatalogSnapshot
        from terralab3d.domain.solar_system.models import ScientificObserver

        # No es baixen ni es distribueixen nuclis en executar la suite.
        root_env = os.environ.get("TERRALAB_URANUS_TEST_KERNELS")
        if not root_env:
            self.skipTest("Cal indicar el directori local de nuclis d'aquesta prova")
        root = Path(root_env)
        files = [
            ("LSK","naif0012.tls",[]), ("PCK","pck00011.tpc",[]), ("SPK","de440s.bsp",[0,10,399]),
            ("SPK","ura111.bsp",[799]), ("FK","uranus_ringframes_rfrench20201201_v1.tf",[]),
        ]
        for _, name, _ in files:
            self.assertTrue((root/name).is_file(),name)
        with TemporaryDirectory() as work:
            folder = Path(work)/"solar-system"/"kernels"
            manifests = folder/"manifests"
            manifests.mkdir(parents=True)
            # Els kernels han de romandre sota el data root que valida el gestor.
            for _, name, _ in files:
                from shutil import copyfile
                copyfile(root/name,folder/name)
            manifest=manifests/"kernel_manifest.json"
            manifest.write_text(json.dumps({"kernelGeneration":"QA-799","aberrationPolicy":"LT+S",
                "kernels":[{"kernelId":n,"fileName":n,"relativePath":n,"kernelType":kind,
                            "priority":i,"installed":True,"bodyIds":ids}
                           for i,(kind,n,ids) in enumerate(files)]}))
            catalog=SatelliteCatalogSnapshot("test","2026",0,{},(),0,0,0)
            date=datetime(2026,7,9,tzinfo=timezone.utc)
            obs=ScientificObserver(41.3874,2.1686,25)
            baseline=SpiceEphemerisAdapter(manifest,catalog)
            try:
                regular = next(p for p in baseline.snapshot(date,obs).to_dict()["planets"] if p["id"]=="uranus")
                self.assertNotIn("uranusRingPhoto",regular)
            finally:
                baseline.close()
            candidate=fixture()
            cell=candidate["components"][0]["cells"][0]
            cell.update({"observerOpeningSine":[-1,-.8],"solarOpeningSine":[-1,-.8],"phaseDeg":[0,5]})
            (manifests/"uranus_ring_model.json").write_text(json.dumps(candidate))
            calibrated=SpiceEphemerisAdapter(manifest,catalog)
            try:
                render = next(p for p in calibrated.snapshot(date,obs).to_dict()["planets"] if p["id"]=="uranus")
                payload = render.pop("uranusRingPhoto")
                self.assertEqual(payload["components"][0]["id"],"epsilon")
                from math import hypot
                self.assertAlmostEqual(hypot(*payload["components"][0]["focalToENUQuaternion"]),1)
                # El comptador de temps de CPU no és geometria ni fotometria.
                render["orientation"].pop("computeMs")
                regular["orientation"].pop("computeMs")
                self.assertEqual(render,regular)
            finally:
                calibrated.close()
