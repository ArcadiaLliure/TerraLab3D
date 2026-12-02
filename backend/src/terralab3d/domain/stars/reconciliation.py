"""Identitats, èpoques i resolució de sistemes del catàleg resident."""
from collections import Counter, defaultdict
from dataclasses import dataclass

import numpy as np
from scipy.spatial import cKDTree

from .models import StarBatch

ARCSEC = np.pi / (180 * 3600)


def directions(ra, dec):
    ra, dec = np.radians(ra), np.radians(dec)
    return np.column_stack((np.cos(dec)*np.cos(ra), np.cos(dec)*np.sin(ra), np.sin(dec)))


def epoch_vectors(rows):
    """Propaga J2000 a J2016 al pla tangent, també quan RA travessa el pol."""
    ra = np.radians([r["ra"] for r in rows])
    dec = np.radians([r["dec"] for r in rows])
    east = np.column_stack((-np.sin(ra), np.cos(ra), np.zeros(len(rows))))
    north = np.column_stack((-np.sin(dec)*np.cos(ra), -np.sin(dec)*np.sin(ra), np.cos(dec)))
    xyz = directions(np.degrees(ra), np.degrees(dec))
    for field, axis in (("pmra", east), ("pmdec", north)):
        motion = np.array([r[field] or 0 for r in rows])
        xyz += axis * (motion * .016 * ARCSEC)[:, None]
    return xyz / np.linalg.norm(xyz, axis=1)[:, None]


def match_radius(row):
    error = np.hypot(row.get("coo_err_maj") or 0, 16 * (row.get("pm_err_maj") or 0))
    floor = 1.0 if row["pmra"] is None or row["pmdec"] is None else .25
    return min(3., max(floor, 3 * error / 1000)) * ARCSEC


def gaia_ids(row):
    return {int(a.split()[-1]) for a in row["aliases"] if a.startswith("Gaia DR3 ")}


@dataclass
class ResidentCatalog:
    batch: StarBatch | None
    counts: dict
    occupied_ids: np.ndarray
    positions: cKDTree | None

    def deep_overlap(self, batch):
        namespace = self.batch.namespace if self.batch is not None else "simbad"
        compatible = batch.namespace == namespace if not batch.source_namespaces else np.array(
            [batch.source_namespaces.get(i,batch.namespace)==namespace for i in range(len(batch))],dtype=bool)
        mask = np.isin(batch.source_id,self.occupied_ids) & compatible
        if self.batch is not None:
            verified_ids = {value for row in self.batch.simbad.values() for value in gaia_ids(row)}
            if verified_ids:
                is_dr3 = batch.namespace == "gaia-dr3" if not batch.source_namespaces else np.array(
                    [batch.source_namespaces.get(i,batch.namespace)=="gaia-dr3" for i in range(len(batch))],dtype=bool)
                mask |= np.isin(batch.source_id,list(verified_ids)) & is_dr3
        if self.batch is not None and batch.simbad:
            identities = {row["key"] for row in self.batch.simbad.values()}
            for index,row in batch.simbad.items():
                if row["key"] in identities:
                    mask[index] = True
        if self.positions is not None and len(batch):
            distances, _ = self.positions.query(directions(batch.ra,batch.dec), distance_upper_bound=.25*ARCSEC)
            # Entre registres SIMBAD usem la identitat, no la proximitat d'una doble resolta.
            for index in batch.simbad:
                distances[index] = np.inf
            mask |= np.isfinite(distances)
        return mask


def reconcile(gaia: StarBatch | None, records: list[dict]) -> ResidentCatalog:
    """Resol primer els ID, després parelles unívoques al mateix marc i època."""
    n = len(gaia) if gaia is not None else 0
    counts = Counter(gaia=n, simbad=len(records), exactes=0, astrometriques=0, suplements=0,
                     ambigues=0, components_gaia=0, components_simbad=0, qualitat=0)
    by_id = {int(v): i for i, v in enumerate(gaia.source_id)} if gaia is not None else {}
    xyz = directions(gaia.ra, gaia.dec) if gaia is not None else np.empty((0,3))
    tree = cKDTree(xyz)
    suppressed_gaia = set()
    suppressed_names = set()
    occupied = set(by_id)
    child_positions = []
    good = []
    for row in records:
        if row["vqual"] == "E" or row["otype"] in {"SN*", "No*"}:
            counts["qualitat"] += 1
        else:
            good.append(row)
    names = {" ".join(r["main_id"].split()):r for r in good}
    for row in good:
        name = " ".join(row["main_id"].split())
        multiple = row["path"].split(" > ")[1:2] == ["**"]
        members = list(row["children"])
        # Alguns sistemes de SIMBAD tenen components resolts sense h_link.
        # Confirmem la designació de component amb posició i suma de flux B/A.
        if multiple and not members:
            pair = [names.get(name+" "+suffix) or names.get(name+suffix) for suffix in ("A","B")]
            if all(pair):
                flux_mag = -2.5*np.log10(sum(10**(-.4*c["v"]) for c in pair))
                separation = np.linalg.norm(directions([row["ra"]],[row["dec"]])
                                            - directions([pair[0]["ra"]],[pair[0]["dec"]]))
                if separation < 3*ARCSEC and abs(row["v"]-flux_mag) < .25:
                    for c in pair:
                        members.append(dict(c, name=c["main_id"], gaia=next(
                            (a for a in c["aliases"] if a.startswith("Gaia DR3 ")), None)))
        for child in members:
            child_name = " ".join(child["name"].split())
            if not multiple:
                # Un h_link també pot descriure un acompanyant d'una estrella individual.
                # Exigim component de la mateixa designació i fotometria consistent.
                c = names.get(child_name)
                suffix = child_name.removeprefix(name).strip()
                if c is None or suffix not in ("A","B","Aa","Ab") or c["v"] < row["v"]-.05:
                    continue
            suppressed_names.add(child_name)
            if child["gaia"]:
                cid = int(child["gaia"].split()[-1])
                occupied.add(cid)
                if cid in by_id:
                    suppressed_gaia.add(by_id[cid])
            if child["ra"] is not None and child["dec"] is not None:
                child_positions.append(child)
    children_xyz = epoch_vectors(child_positions)
    for group in tree.query_ball_point(children_xyz, .25*ARCSEC):
        suppressed_gaia.update(group)
    rows = [r for r in good if " ".join(r["main_id"].split()) not in suppressed_names]
    counts["components_simbad"] = len(good)-len(rows)
    projected = epoch_vectors(rows)
    neighbours = tree.query_ball_point(projected, 3*ARCSEC)
    matches = {}
    claims = defaultdict(list)
    ambiguous = set()
    for i,row in enumerate(rows):
        exact = {by_id[g] for g in gaia_ids(row) if g in by_id}
        if len(exact) == 1:
            claims[next(iter(exact))].append((i, "exactes"))
        elif exact:
            ambiguous.add(i)
        else:
            near = list(neighbours[i])
            if not row["path"].startswith("* > **"):
                near = [j for j in near if j not in suppressed_gaia]
            if gaia is not None and gaia.namespace == "gaia-dr3" and gaia_ids(row):
                # Un altre ID DR3 verificat representa una font diferent.
                near = []
            if len(near) == 1 and np.linalg.norm(projected[i]-xyz[near[0]]) <= match_radius(row):
                claims[near[0]].append((i, "astrometriques"))
            elif near:
                ambiguous.add(i)
    for j, candidates in claims.items():
        exact = [(i,k) for i,k in candidates if k=="exactes"]
        eligible = exact or candidates
        if len(eligible)==1:
            suppressed_gaia.discard(j)
            i, kind = eligible[0]
            matches[i] = j
            counts[kind] += 1
        ambiguous.update(i for i,_ in candidates if i not in matches)
    counts["ambigues"] = len(ambiguous)
    counts["components_gaia"] = len(suppressed_gaia)
    base = [i for i in range(n) if i not in suppressed_gaia]
    remap = {j:i for i,j in enumerate(base)}
    cols = {k: list(getattr(gaia,k)[base]) if gaia is not None else []
            for k in ("ra","dec","mag","bp_rp","source_id")}
    metadata = {}
    resident_positions = list(children_xyz)
    for i,row in enumerate(rows):
        if i in ambiguous:
            continue
        j = matches.get(i)
        if j is None:
            index = len(cols["ra"])
            for k,v in zip(cols,(row["ra"],row["dec"],row["v"],np.nan,0),strict=True):
                cols[k].append(v)
            counts["suplements"] += 1
        else:
            index = remap[j]
        metadata[index] = row
        occupied.update(gaia_ids(row))
        resident_positions.append(projected[i])
    namespaces = {remap[index]:namespace for index,namespace in gaia.source_namespaces.items() if index in remap} if gaia is not None else {}
    batch = StarBatch(**cols,simbad=metadata,namespace=gaia.namespace if gaia is not None else "simbad",
                      source_namespaces=namespaces) if cols["ra"] else None
    return ResidentCatalog(batch,dict(counts),np.asarray(sorted(occupied),dtype=np.int64),cKDTree(resident_positions) if resident_positions else None)
