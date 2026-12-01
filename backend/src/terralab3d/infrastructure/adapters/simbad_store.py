"""Biblioteca SIMBAD incremental; només publica intervals complets i verificats."""
from __future__ import annotations

import hashlib
import json
import math
import re
import sqlite3
from contextlib import contextmanager

from .simbad_catalog import canonical, read_snapshot, snapshot_path

GENERAL_ROWS = 100_000


def store_path():
    return snapshot_path().with_name("catalog.sqlite")


@contextmanager
def connect(*, create=False):
    path = store_path()
    if create:
        path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path if create else path.as_uri() + "?mode=ro", uri=not create, timeout=30)
    try:
        yield connection
    finally:
        connection.close()


def initialize():
    with connect(create=True) as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS stars (
                key TEXT PRIMARY KEY, oid TEXT UNIQUE, name TEXT NOT NULL,
                ra REAL NOT NULL, dec REAL NOT NULL, v REAL NOT NULL,
                payload TEXT NOT NULL, digest TEXT NOT NULL, excluded INTEGER NOT NULL DEFAULT 0,
                system INTEGER NOT NULL DEFAULT 0);
            CREATE INDEX IF NOT EXISTS stars_v ON stars(v);
            CREATE INDEX IF NOT EXISTS stars_position ON stars(dec,ra);
            CREATE INDEX IF NOT EXISTS stars_name ON stars(name);
            CREATE TABLE IF NOT EXISTS partitions (
                key TEXT PRIMARY KEY, count INTEGER NOT NULL, digest TEXT NOT NULL, query TEXT NOT NULL, bounds TEXT);
            CREATE TABLE IF NOT EXISTS partition_stars (part TEXT, key TEXT, PRIMARY KEY(part,key));
        """)
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if version not in (0,1):
            raise ValueError("Versió desconeguda de la biblioteca SIMBAD")
        if version == 0:
            db.execute("PRAGMA user_version=1")
            db.commit()
        if "bounds" not in {row[1] for row in db.execute("PRAGMA table_info(partitions)")}:
            db.execute("ALTER TABLE partitions ADD COLUMN bounds TEXT")
            for key,query in db.execute("SELECT key,query FROM partitions").fetchall():
                def value(pattern,default=None):
                    match = re.search(pattern+r"([-+\d.eE]+)",query)
                    return float(match[1]) if match else default
                bounds = (value(r"v.flux>"),value(r"v.flux<="),value(r"b.ra>="),value(r"b.ra<"),value(r"b.dec>="),value(r"b.dec<=?"))
                if all(v is not None for v in bounds[1:]):
                    db.execute("UPDATE partitions SET bounds=? WHERE key=?", (json.dumps(bounds),key))
            db.commit()
        if db.execute("SELECT 1 FROM metadata WHERE key='initialized'").fetchone():
            if not get_meta(db,"normalizedNames",False):
                for key,name in db.execute("SELECT key,name FROM stars").fetchall():
                    db.execute("UPDATE stars SET name=? WHERE key=?", (" ".join(name.split()),key))
                set_meta(db,"normalizedNames",True)
                db.commit()
            if not get_meta(db,"signatureSchema",False):
                parts = list(db.execute("SELECT key,count,digest FROM partitions ORDER BY key"))
                set_meta(db,"sha256",hashlib.sha256(canonical({"legacy":get_meta(db,"legacySha256"),"parts":parts})).hexdigest())
                set_meta(db,"signatureSchema",1)
                db.commit()
            return
        if snapshot_path().is_file():
            manifest, rows = read_snapshot(snapshot_path())
            insert_rows(db, rows)
            set_meta(db, "magnitudeLimit", manifest.get("magnitude_limit", 6.5))
            set_meta(db, "legacySha256", manifest["sha256"])
            set_meta(db, "starCount", len(rows))
        set_meta(db, "initialized", True)
        set_meta(db, "normalizedNames", True)
        set_meta(db, "signatureSchema", 1)
        db.commit()


def set_meta(db, key, value):
    db.execute("INSERT OR REPLACE INTO metadata VALUES (?,?)", (key, json.dumps(value, allow_nan=False)))


def get_meta(db, key, default=None):
    result = db.execute("SELECT value FROM metadata WHERE key=?", (key,)).fetchone()
    return json.loads(result[0]) if result else default


def insert_rows(db, rows):
    keys = []
    for row in rows:
        payload = canonical(row)
        name = " ".join(row["main_id"].split())
        existing = db.execute("SELECT key FROM stars WHERE name=?", (name,)).fetchone()
        if existing:
            # La identitat del snapshot anterior es conserva en ampliar la biblioteca.
            row = dict(row, key=existing[0])
            payload = canonical(row)
        db.execute("""INSERT OR REPLACE INTO stars
            (key,oid,name,ra,dec,v,payload,digest,system) VALUES (?,?,?,?,?,?,?,?,?)""",
            (row["key"], row.get("oid"), name, row["ra"], row["dec"], row["v"],
             payload.decode(), hashlib.sha256(payload).hexdigest(),
             int(bool(row["children"]) or row["path"].startswith("* > **"))))
        keys.append(row["key"])
    return keys


def partition_digest(db, key):
    records = list(db.execute("""SELECT s.key,s.payload,s.digest FROM partition_stars p
        JOIN stars s ON s.key=p.key WHERE p.part=? ORDER BY s.key""", (key,)))
    for _, payload, digest in records:
        decode(payload, digest)
    return len(records), hashlib.sha256(canonical([(r[0],r[2]) for r in records])).hexdigest()


def decode(payload, digest):
    if hashlib.sha256(payload.encode()).hexdigest() != digest:
        raise ValueError("Checksum d'un registre SIMBAD incorrecte")
    return json.loads(payload)


def summary():
    if not store_path().is_file():
        return None
    with connect() as db:
        limit = get_meta(db, "magnitudeLimit")
        if limit is None:
            return None
        count = get_meta(db,"starCount")
        if count is None:
            count = db.execute("SELECT COUNT(*) FROM stars WHERE v<=?", (limit,)).fetchone()[0]
        return {"magnitudeLimit": limit, "starCount": count,
                "requestedMagnitudeLimit": get_meta(db,"requestedMagnitudeLimit",limit),
                "sha256": get_meta(db, "sha256", get_meta(db, "legacySha256")),
                "partitions": db.execute("SELECT COUNT(*) FROM partitions").fetchone()[0]}


def load_general():
    state = summary()
    if state is None:
        return None
    with connect() as db:
        return [decode(*row) for row in db.execute(
            "SELECT payload,digest FROM stars WHERE v<=? ORDER BY v,key LIMIT ?",
            (state["magnitudeLimit"], GENERAL_ROWS))]


def refresh_exclusions(db, cancelled):
    """Aplica la mateixa política pura als grups, també entre lots diferents."""
    from terralab3d.domain.stars.reconciliation import reconcile
    db.execute("UPDATE stars SET excluded=0")
    for payload, digest in db.execute("SELECT payload,digest FROM stars WHERE system=1"):
        if cancelled.is_set():
            raise InterruptedError("Adquisició SIMBAD cancel·lada")
        parent = decode(payload, digest)
        name = " ".join(parent["main_id"].split())
        names = {" ".join(c["name"].split()) for c in parent["children"]} | {name+suffix for suffix in (" A", " B", "A", "B")}
        members = [parent]
        for child_name in names:
            members.extend(decode(*r) for r in db.execute(
                "SELECT payload,digest FROM stars WHERE name=?", (child_name,)))
        unique = {row["key"]: row for row in members}
        retained = reconcile(None, list(unique.values())).batch
        retained_keys = {row["key"] for row in retained.simbad.values()} if retained else set()
        for key in unique.keys() - retained_keys:
            db.execute("UPDATE stars SET excluded=1 WHERE key=?", (key,))


def publish(limit, cancelled):
    with connect(create=True) as db:
        refresh_exclusions(db, cancelled)
        if cancelled.is_set():
            raise InterruptedError("Adquisició SIMBAD cancel·lada")
        parts = list(db.execute("SELECT key,count,digest FROM partitions ORDER BY key"))
        set_meta(db, "magnitudeLimit", limit)
        set_meta(db, "starCount", db.execute("SELECT COUNT(*) FROM stars WHERE v<=?",(limit,)).fetchone()[0])
        set_meta(db, "sha256", hashlib.sha256(canonical({"legacy":get_meta(db,"legacySha256"),"parts":parts})).hexdigest())
        db.commit()
    return summary()


def cone_records(ra, dec, radius, limit):
    state = summary()
    if state is None:
        return
    if not all(math.isfinite(v) for v in (ra, dec, radius, limit)) or not 0 < radius <= 180:
        raise ValueError("Con SIMBAD invàlid")
    # La caixa és conservadora. La màscara esfèrica exacta s'aplica a l'adaptador.
    low, high = max(-90, dec-radius), min(90, dec+radius)
    width = 180 if low <= -90 or high >= 90 else math.degrees(math.asin(min(1, math.sin(math.radians(radius))/math.cos(math.radians(dec)))))
    if radius >= 90:
        width = 180
    where = "v<=? AND dec BETWEEN ? AND ? AND excluded=0"
    parameters = [min(limit,state["magnitudeLimit"]),low,high]
    if width < 180:
        left, right = (ra-width-1e-8) % 360, (ra+width+1e-8) % 360
        where += " AND ra BETWEEN ? AND ?" if left<=right else " AND (ra>=? OR ra<=?)"
        parameters.extend((left,right))
    with connect() as db:
        cursor = db.execute("SELECT payload,digest FROM stars INDEXED BY stars_position WHERE "+where+" ORDER BY v,key", parameters)
        for payload, digest in cursor:
            row = decode(payload, digest)
            if width >= 180 or abs((row["ra"]-ra+180) % 360-180) <= width+1e-8:
                yield row
