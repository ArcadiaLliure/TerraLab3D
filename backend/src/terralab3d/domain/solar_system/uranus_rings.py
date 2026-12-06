"""Perfils d’Urà limitats al domini fotomètric validat; cap extrapolació."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from itertools import product
import math
from typing import Any

FRAME_SHA256 = "b006425c8896f68eb2ff5a8b69edfa63d106a13f2c84e4acb12ad6371395fcfb"
FRAMES = {
    **{key: f"URING_{key.upper()}" for key in ("6", "5", "4", "alpha", "beta",
                                               "eta", "gamma", "delta", "lambda", "epsilon")},
    **{key: "URANUS_EQUATORIAL" for key in ("mu", "nu", "zeta", "zeta-c", "zeta-cc")},
    "eta-c": "URING_ETA", "delta-c": "URING_DELTA",
}


def _number(value: Any, minimum: float, maximum: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("S'esperava una magnitud numèrica")
    if not math.isfinite(value) or not minimum <= value <= maximum:
        raise ValueError("Magnitud fotomètrica o geomètrica fora de rang")
    return float(value)


def _interval(value: Any, low: float, high: float, signed: bool = False) -> tuple[float, float]:
    if not isinstance(value, list) or len(value) != 2:
        raise ValueError("Interval de calibratge no vàlid")
    a, b = (_number(x, low, high) for x in value)
    if a >= b or (signed and a * b <= 0):
        raise ValueError("Un domini de calibratge no cobreix dos costats del pla")
    return a, b


def _ids(value: Any) -> tuple[str, ...]:
    if (not isinstance(value, list) or not value or len(value) > 80
            or any(not isinstance(x, str) or not x.strip() or len(x) > 240 for x in value)
            or len(set(value)) != len(value)):
        raise ValueError("Procedència primària o de validació incompleta")
    return tuple(value)


@dataclass(frozen=True, slots=True)
class RadialShape:
    inner_km: float
    outer_km: float
    peak_km: float | None

    @classmethod
    def from_dict(cls, p: dict[str, Any]) -> RadialShape:
        a, b = _interval([p.get("innerKm"),p.get("outerKm")],1,150000)
        peak = p.get("peakKm")
        if peak is not None:
            peak = _number(peak,a,b)
            if not a < peak < b:
                raise ValueError("Pic del perfil fora de la banda")
        return cls(a,b,peak)

    def wire(self, radial_integral_km: float) -> dict[str, float | str]:
        result = {"kind": "uniform", "innerKm": self.inner_km, "outerKm": self.outer_km,
                  "radialIntegralKm": radial_integral_km}
        if self.peak_km is not None:
            result.update({"kind": "triangle", "peakKm": self.peak_km})
        return result


@dataclass(frozen=True, slots=True)
class PhotometricCell:
    domains: tuple[tuple[float, float], tuple[float, float], tuple[float, float]]
    corner_integrals: tuple[float, ...]
    apoapsis_integrals: tuple[float, ...] | None

    @classmethod
    def from_dict(cls, cell: dict[str, Any]) -> PhotometricCell:
        # Extrems de la cel·la en fase, obertura signada a l'observador i obertura solar.
        domains = (_interval(cell.get("phaseDeg"),0,180),
                   _interval(cell.get("observerOpeningSine"),-1,1,signed=True),
                   _interval(cell.get("solarOpeningSine"),-1,1,signed=True))

        def corners(value: Any) -> tuple[float, ...]:
            if not isinstance(value,list) or len(value)!=8:
                raise ValueError("La cel·la necessita vuit nodes calibrats")
            return tuple(_number(x,0,10000) for x in value)

        apo = cell.get("apoapsisIntegralsKm")
        return cls(domains,corners(cell.get("integralsKm")),corners(apo) if apo is not None else None)

    def evaluate(self, phase: float, obs: float, sun: float) -> tuple[float, float | None] | None:
        coords = (phase, obs, sun)
        if not all(lo <= x <= hi for x,(lo,hi) in zip(coords,self.domains,strict=True)):
            return None
        t = tuple((x-lo)/(hi-lo) for x,(lo,hi) in zip(coords,self.domains,strict=True))
        # Ordre lexicogràfic (fase, observador, Sol), amb el Sol com a eix ràpid.
        weights = tuple(math.prod(t[i] if high else 1-t[i] for i,high in enumerate(corner))
                        for corner in product((False, True), repeat=3))
        primary = math.fsum(x*w for x,w in zip(self.corner_integrals,weights,strict=True))
        secondary = None if self.apoapsis_integrals is None else math.fsum(
            x*w for x,w in zip(self.apoapsis_integrals,weights,strict=True))
        return primary, secondary


@dataclass(frozen=True, slots=True)
class RingComponentModel:
    component_id: str
    frame: str
    semi_major_km: float
    eccentricity: float
    periapsis_shape: RadialShape
    apoapsis_shape: RadialShape | None
    cells: tuple[PhotometricCell, ...]

    @classmethod
    def from_dict(cls, p: dict[str, Any]) -> RingComponentModel:
        identifier = p.get("id")
        if identifier not in FRAMES or p.get("frame") != FRAMES[identifier]:
            raise ValueError("Marc focal no admès per aquest component")
        cells = p.get("cells")
        if not isinstance(cells,list) or not 1 <= len(cells) <= 64:
            raise ValueError("Nombre de cel·les fora de rang")
        cells = tuple(PhotometricCell.from_dict(c) for c in cells)
        apo = p.get("apoapsisShape")
        if apo is not None and p.get("azimuthModel") != "cosine-between-apsides":
            raise ValueError("Cal identificar el model validat de variació entre àpsides")
        if any((cell.apoapsis_integrals is None) != (apo is None) for cell in cells):
            raise ValueError("L'apoàpside necessita geometria i fotometria independents")
        for a,b in product(cells,cells):
            if a is b:
                continue
            if all(max(x[0],y[0]) < min(x[1],y[1]) for x,y in zip(a.domains,b.domains,strict=True)):
                raise ValueError("Cel·les de calibratge superposades; no hi ha un valor únic")
        peri_shape = RadialShape.from_dict(p["shape"])
        apo_shape = RadialShape.from_dict(apo) if apo is not None else None
        if apo_shape is not None and (peri_shape.peak_km is None) != (apo_shape.peak_km is None):
            raise ValueError("Els perfils dels dos àpsides han de compartir la forma del model")
        return cls(identifier,FRAMES[identifier],_number(p.get("semiMajorKm"),1,150000),
                   _number(p.get("eccentricity"),0,.1),peri_shape,apo_shape,cells)

    def radiance(self, phase: float, obs: float, sun: float) -> tuple[dict,dict | None] | None:
        found = [value for cell in self.cells if (value:=cell.evaluate(phase,obs,sun)) is not None]
        if not found:
            return None
        primary, secondary = found[0]
        if any(not math.isclose(primary,p,rel_tol=1e-8,abs_tol=1e-12)
               or not math.isclose(secondary or 0,s or 0,rel_tol=1e-8,abs_tol=1e-12)
               for p,s in found[1:]) or max(primary,secondary or 0) <= 0:
            return None
        return (self.periapsis_shape.wire(primary),
                self.apoapsis_shape.wire(secondary) if self.apoapsis_shape is not None and secondary is not None else None)



@dataclass(frozen=True, slots=True)
class UranusRingModel:
    version: str
    primary_products: tuple[str, ...]
    validation_products: tuple[str, ...]
    components: tuple[RingComponentModel, ...]

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> UranusRingModel:
        if (payload.get("schema")!="terralab.uranus-ring-model.v1" or payload.get("status")!="validated"
                or payload.get("band")!="V" or payload.get("frameSha256")!=FRAME_SHA256):
            raise ValueError("Recurs d'Urà no homologat per al detector V")
        version = payload.get("version")
        if not isinstance(version,str) or not version.strip() or len(version)>128:
            raise ValueError("Cal identificar la versió de calibratge")
        primary = _ids(payload.get("primaryProducts"))
        validation = _ids(payload.get("validationProducts"))
        if set(primary) & set(validation):
            raise ValueError("Les dades de validació no poden coincidir amb les de l'ajust")
        components = payload.get("components")
        if not isinstance(components,list) or not 1 <= len(components) <= len(FRAMES):
            raise ValueError("Llista de components no vàlida")
        parsed = tuple(RingComponentModel.from_dict(item) for item in components)
        if len(set(c.component_id for c in parsed)) != len(parsed):
            raise ValueError("Component d'Urà duplicat")
        return cls(version,primary,validation,parsed)


@dataclass(frozen=True, slots=True)
class UranusRingPhoto:
    timestamp_utc: datetime
    heliocentric_distance_au: float
    sun_direction_enu: tuple[float,float,float]
    version: str
    components: tuple[dict[str, Any], ...]

    def to_dict(self, observer_generation: int) -> dict[str, Any]:
        return {"schema":"terralab.uranus-ring-photo.v1","status":"validated","band":"V",
                "timestampUtc":self.timestamp_utc.astimezone(timezone.utc).isoformat().replace("+00:00","Z"),
                "observerGeneration":observer_generation,
                "heliocentricDistanceAu":self.heliocentric_distance_au,"sunDirectionENU":list(self.sun_direction_enu),
                "provenance":self.version,"components":list(self.components)}
