"""Adquisició incremental per magnitud i particions adaptatives SIMBAD."""
import hashlib
import math
import json
from datetime import datetime, timezone
from threading import Lock

from terralab3d.infrastructure.adapters import simbad_store as store
from terralab3d.infrastructure.adapters.simbad_catalog import canonical, validate_rows
from .simbad_acquirer import FROM, VISUAL, SELECT, QUERIES, parse_table
from .simbad_tap import BASE, BATCH_ROWS, PartitionTooLarge, query

_WRITER = Lock()


def magnitude(value):
    if type(value) not in (int, float) or not math.isfinite(value) or not -27 <= value <= 100:
        raise ValueError("La magnitud màxima SIMBAD ha de ser un nombre entre −27 i 100")
    return float(value)


def normalize(stars, links, limit):
    children = {}
    for link in links:
        children.setdefault(link["parent"], {})[link["child"]] = dict(
            name=link["child_name"], gaia=link["gaia"],
            **{k:float(link[k]) if link[k] is not None else None for k in ("ra","dec","pmra","pmdec")})
    rows = []
    for raw in stars:
        row = {k:raw[k] for k in ("main_id","coo_bibcode","pm_bibcode","sp_type","otype","path","vqual","vref","bqual","bref")}
        row.update(oid=raw["oid"], key="simbad:oid:"+raw["oid"])
        for key in ("ra","dec","pmra","pmdec","plx_value","coo_err_maj","pm_err_maj","v","bmag"):
            row["b" if key=="bmag" else key] = float(raw[key]) if raw[key] is not None else None
        row["aliases"] = sorted({" ".join(a.split()) for a in raw["ids"].split("|")
            if a.startswith(("NAME ","Gaia DR3 ","HIP ","HR ","HD ","* ","** ","V* "))})
        row["children"] = sorted(children.get(raw["oid"], {}).values(), key=lambda c:c["name"])
        rows.append(row)
    validate_rows(rows, limit)
    return rows


def condition(bounds):
    low, high, ra0, ra1, dec0, dec1 = bounds
    result = f"v.flux<={high} AND b.ra>={ra0} AND b.ra<{ra1} AND b.dec>={dec0} AND b.dec{'<=' if dec1==90 else '<'}{dec1}"
    if low is not None:
        result += f" AND v.flux>{low}"
    return result


def split(bounds):
    low, high, ra0, ra1, dec0, dec1 = bounds
    floor = -27 if low is None else low
    if high-floor > .25:
        middle = (floor+high)/2
        return (low,middle,ra0,ra1,dec0,dec1), (middle,high,ra0,ra1,dec0,dec1)
    if ra1-ra0 >= dec1-dec0 and ra1-ra0 > 1e-6:
        middle = (ra0+ra1)/2
        return (low,high,ra0,middle,dec0,dec1), (low,high,middle,ra1,dec0,dec1)
    if dec1-dec0 > 1e-6:
        middle = (dec0+dec1)/2
        return (low,high,ra0,ra1,dec0,middle), (low,high,ra0,ra1,middle,dec1)
    raise ValueError("Partició SIMBAD indivisible que supera els límits del servei")


def uncovered(bounds, covered):
    """Resta una caixa verificada sense repetir intervals ni regions adquirits."""
    current = [float("-inf") if bounds[0] is None else bounds[0], *bounds[1:]]
    other = [float("-inf") if covered[0] is None else covered[0], *covered[1:]]
    intersection = []
    for axis in (0,2,4):
        lo,hi = max(current[axis],other[axis]),min(current[axis+1],other[axis+1])
        if lo>=hi:
            return [bounds]
        intersection.extend((lo,hi))
    remaining = []
    for axis in (0,2,4):
        lo,hi = intersection[axis:axis+2]
        if current[axis]<lo:
            slab = current.copy(); slab[axis+1]=lo
            remaining.append(slab); current[axis]=lo
        if current[axis+1]>hi:
            slab = current.copy(); slab[axis]=hi
            remaining.append(slab); current[axis+1]=hi
    return [tuple([None if r[0]==float("-inf") else r[0],*r[1:]]) for r in remaining]


def acquire(limit, cancelled, progress=lambda *_:None, *, run_query=query):
    limit = magnitude(limit)
    while not _WRITER.acquire(timeout=.2):
        if cancelled.is_set():
            raise InterruptedError("Adquisició SIMBAD cancel·lada")
    try:
        store.initialize()
        with store.connect(create=True) as db:
            store.set_meta(db,"requestedMagnitudeLimit",limit)
            store.set_meta(db,"endpoint",BASE)
            store.set_meta(db,"lastAcquisitionStartedAt",datetime.now(timezone.utc).isoformat())
            db.commit()
        state = store.summary()
        low = state["magnitudeLimit"] if state else None
        if low is not None and limit <= low:
            return state
        pending = [(low,limit,0.,360.,-90.,90.)]
        completed = 0
        with store.connect() as db:
            for key,expected,digest,raw_bounds in db.execute("SELECT key,count,digest,bounds FROM partitions"):
                if raw_bounds is None:
                    continue
                if cancelled.is_set():
                    raise InterruptedError("Adquisició SIMBAD cancel·lada")
                covered = tuple(json.loads(raw_bounds))
                revised = [piece for bounds in pending for piece in uncovered(bounds,covered)]
                if revised != pending and hashlib.sha256(condition(covered).encode()).hexdigest()==key:
                    if (expected,digest)==store.partition_digest(db,key):
                        pending = revised
                        completed += 1
        while pending:
            if cancelled.is_set():
                raise InterruptedError("Adquisició SIMBAD cancel·lada")
            bounds = pending.pop(0)
            where = condition(bounds)
            key = hashlib.sha256(where.encode()).hexdigest()
            progress(completed, len(pending)+1, f"Preparant lot · fins a V={bounds[1]:g}")
            with store.connect() as db:
                cached = db.execute("SELECT count,digest FROM partitions WHERE key=?", (key,)).fetchone()
                if cached and tuple(cached)==store.partition_digest(db,key):
                    completed += 1
                    continue
            count_query = f"SELECT COUNT(*) AS n {FROM} WHERE {VISUAL} AND {where}"
            try:
                expected = int(parse_table(run_query(count_query,cancelled))[0]["n"])
                if expected >= BATCH_ROWS:
                    raise PartitionTooLarge("Cal dividir el lot")
                stars_query = SELECT+FROM+" JOIN ids i ON i.oidref=b.oid LEFT OUTER JOIN flux blue ON blue.oidref=b.oid AND blue.filter='B' AND blue.system='V' WHERE "+VISUAL+" AND "+where
                systems_query = QUERIES["systems"].replace("v.flux<=6.5", where)
                stars = parse_table(run_query(stars_query,cancelled)) if expected else []
                if len(stars)!=expected or len({r["oid"] for r in stars})!=expected:
                    raise ValueError("La cardinalitat i els identificadors del lot SIMBAD no coincideixen")
                links = parse_table(run_query(systems_query,cancelled)) if expected else []
                if len(links)>=BATCH_ROWS:
                    raise PartitionTooLarge("Massa relacions de sistemes al lot")
                rows = normalize(stars,links,limit)
            except PartitionTooLarge:
                pending[0:0] = split(bounds)
                continue
            if cancelled.is_set():
                raise InterruptedError("Adquisició SIMBAD cancel·lada")
            with store.connect(create=True) as db:
                keys = store.insert_rows(db,rows)
                db.execute("DELETE FROM partition_stars WHERE part=?", (key,))
                db.executemany("INSERT INTO partition_stars VALUES (?,?)", [(key,k) for k in keys])
                count, digest = store.partition_digest(db,key)
                db.execute("INSERT OR REPLACE INTO partitions VALUES (?,?,?,?,?)", (key,count,digest,stars_query,json.dumps(bounds)))
                db.commit()
            completed += 1
            progress(completed,len(pending),f"Lot verificat · {expected:,} registres · fins a V={bounds[1]:g}")
        return store.publish(limit,cancelled)
    finally:
        _WRITER.release()
