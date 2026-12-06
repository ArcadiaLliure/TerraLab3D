"""Tria òrbites ACS/HRC per la cobertura geomètrica de la plantilla del detector.

L'entrada és un inventari de les capçaleres originals i geometria Horizons.
No llegeix el senyal dels anells ni certifica una detecció. El resultat només
prioritza quins FITS s'han de descarregar i reduir.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
from pathlib import Path

import numpy as np

from uranus_hst_acs_stack import MEASUREMENT_KM, grid, outside_bands, planetocentric_latitude
from uranus_hst_ansae import AU_KM, Projection

ELLIPSOID_KM = {"equator": 25559, "pole": 24973}
# Error de centrat respecte del WCS nominal; marge de preselecció, no de la reducció.
DETECTOR_MARGIN_PIXELS = 40
MASK_MARGIN_PIXELS = 3


@dataclass(frozen=True)
class Visit:
    name: str
    products: list[str]
    geometry: dict

    def ring_plane(self, x, y):
        cd = np.array(self.geometry["cd"])
        east = cd[0, 0] * x + cd[0, 1] * y
        north = cd[1, 0] * x + cd[1, 1] * y
        proj = Projection(self.geometry["observerAu"] * AU_KM,
                          planetocentric_latitude(self.geometry["latitude"], ELLIPSOID_KM),
                          self.geometry["polePa"])
        return proj.ring_plane(np.deg2rad(east), np.deg2rad(north))

    def footprint(self, x, y):
        g = self.geometry
        ra, dec = g["crval"]
        dra = (g["ra"] - ra + 180) % 360 - 180
        offset = np.linalg.solve(g["cd"], [dra * np.cos(np.deg2rad(dec)), g["dec"] - dec])
        center_x, center_y = np.array(g["crpix"]) + offset
        min_edge = DETECTOR_MARGIN_PIXELS
        return ((x + center_x >= min_edge) & (x + center_x < g["width"] - min_edge)
                & (y + center_y >= min_edge) & (y + center_y < g["height"] - min_edge))

    def reference_support(self, x, y):
        support = self.footprint(x, y)
        for dx in (-MASK_MARGIN_PIXELS, 0, MASK_MARGIN_PIXELS):
            for dy in (-MASK_MARGIN_PIXELS, 0, MASK_MARGIN_PIXELS):
                support &= outside_bands(np.hypot(*self.ring_plane(x + dx, y + dy)))
        return support


def load_visits(inventory):
    groups = {}
    for root, product in inventory.items():
        groups.setdefault(product.get("stackGroup",root[:6]), []).append((root, product))
    visits = {}
    for name, entries in groups.items():
        if len(entries) < 2:
            continue
        entries.sort(key=lambda product: product[1]["utc"])
        _, geometry = entries[len(entries)//2]
        visits[name] = Visit(name, [root for root, _ in entries], geometry)
    return visits


def science_samples(visits):
    """Mateixos bins, sectors i malla de l'apilat; només geometria nominal."""
    gy, gx = grid(720)
    labels, x_samples, y_samples, index_groups = [], [], [], []
    for visit in visits:
        major, minor = visit.ring_plane(gx, gy)
        radius = np.hypot(major, minor)
        sector = (np.abs(minor) <= np.tan(np.deg2rad(22)) * np.abs(major)
                  ) & visit.footprint(gx, gy)
        for band, (lo, hi) in MEASUREMENT_KM.items():
            edges = np.linspace(lo, hi, round((hi-lo)/600)+1)
            for sign in (-1, 1):
                for i, (a, b) in enumerate(zip(edges[:-1], edges[1:], strict=True)):
                    selected = sector & (sign * major > 0) & (radius >= a) & (radius < b)
                    labels.append((visit.name, band, sign, i))
                    x_samples.extend(gx[selected])
                    y_samples.extend(gy[selected])
                    index_groups.extend([len(labels)-1] * np.count_nonzero(selected))
    return labels, np.array(x_samples), np.array(y_samples), np.array(index_groups, dtype=np.intp)


def choose_orbits(candidates, base, targets, n):
    labels, x, y, groups = science_samples(targets)
    sizes = np.bincount(groups, minlength=len(labels))
    if not x.size:
        raise ValueError("Sense mostres projectades a les òrbites de ciència")
    potential = {v.name: v.reference_support(x,y) for v in candidates}
    support = np.zeros(x.size,dtype=np.intp)
    for visit in base:
        support += visit.reference_support(x, y)

    def per_bin(count):
        raw = np.bincount(groups[count >= 2], minlength=len(labels))
        return raw / np.maximum(sizes, 1)

    by_visit = {}
    for key, mask in potential.items():
        visit = key.split(".")[0]
        by_visit[visit] = by_visit[visit] | mask if visit in by_visit else mask.copy()
    ceiling = per_bin(support + sum(by_visit.values()))

    def by_band(fractions):
        return {v.name: {b: float(min(f for f,k in zip(fractions, labels, strict=True)
                                     if k[0]==v.name and k[1]==b))
                         for b in MEASUREMENT_KM} for v in targets}

    before = by_band(per_bin(support))
    picked = []
    # Each bin has equal weight despite different opening and pixel density.
    # A first reference is useful even if no candidate can alone add a second.
    while potential and len(picked)<n:
        def score(key):
            count = support + potential[key]
            cover = per_bin(count)
            one = np.bincount(groups[count >= 1], minlength=len(labels)) / np.maximum(sizes, 1)
            deficit = np.maximum(0, .8-cover)
            return (-float(np.dot(deficit, deficit)), float(np.sum(cover)), float(np.sum(one)))
        useful = [k for k in sorted(potential) if np.any(potential[k] & (support < 2))]
        if not useful:
            break
        best = max(useful, key=score)
        support += potential.pop(best)
        visit = best.split(".")[0]
        potential = {k:v for k,v in potential.items() if k.split(".")[0] != visit}
        picked.append(best)
    return {"selected":picked, "baselineMin":before, "selectedMin":by_band(per_bin(support)),
            "allCandidatesMin":by_band(ceiling),
            "candidateVisitCount":len(candidates), "status":"cobertura teòrica; no és fotometria"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inventory", type=Path)
    parser.add_argument("--targets", nargs="+", required=True)
    parser.add_argument("--baseline", nargs="*", default=[])
    parser.add_argument("--max-additional", type=int, default=8)
    args = parser.parse_args()
    visits = load_visits(json.loads(args.inventory.read_text(encoding="utf-8")))
    target, base = set(args.targets), set(args.baseline)
    visit_stems = {v.split(".")[0] for v in target|base}
    if (len(visit_stems)!=len(target)+len(base) or not target
            or not (target|base) <= visits.keys() or args.max_additional < 0):
        parser.error("Les visites de ciència i de referència han d'existir i ser disjuntes.")
    candidates = [v for k,v in visits.items() if k.split(".")[0] not in visit_stems]
    result = choose_orbits(candidates, [visits[v] for v in sorted(base)],
                           [visits[v] for v in sorted(target)], args.max_additional)
    result["selectedProducts"] = {k:visits[k].products for k in result["selected"]}
    print(json.dumps(result, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
