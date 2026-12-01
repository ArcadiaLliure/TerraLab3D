"""Client TAP asíncron identificat, seqüencial i cancel·lable del mirall SIMBAD."""
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

from terralab3d.infrastructure.adapters.simbad_catalog import ENDPOINT, MAX_BYTES

_LOCK = Lock()
_LAST_REQUEST = 0.0
BASE = ENDPOINT.removesuffix("sync")
BATCH_ROWS = 20000


class PartitionTooLarge(ValueError):
    pass


def request(url, cancelled, *, data=None, method=None, user_agent="TerraLab3D/SIMBAD-batches-1"):
    global _LAST_REQUEST
    for attempt in range(4):
        if cancelled.is_set():
            raise InterruptedError("Adquisició SIMBAD cancel·lada")
        with _LOCK:
            if cancelled.wait(max(0, 1.0-(time.monotonic()-_LAST_REQUEST))):
                raise InterruptedError("Adquisició SIMBAD cancel·lada")
            _LAST_REQUEST = time.monotonic()
        try:
            req = Request(url, data=data, method=method, headers={"User-Agent": user_agent})
            with urlopen(req, timeout=20) as response:
                payload = bytearray()
                while chunk := response.read(65536):
                    if cancelled.is_set():
                        raise InterruptedError("Adquisició SIMBAD cancel·lada")
                    payload.extend(chunk)
                    if len(payload) > MAX_BYTES:
                        raise PartitionTooLarge("El lot SIMBAD supera 32 MiB")
                return response.geturl().replace("http://", "https://", 1), bytes(payload)
        except HTTPError as exc:
            if exc.code not in (429, 500, 502, 503, 504) or attempt == 3:
                raise
            retry = exc.headers.get("Retry-After", "")
            try:
                delay = float(retry)
            except ValueError:
                try:
                    delay = (parsedate_to_datetime(retry)-datetime.now(timezone.utc)).total_seconds()
                except (ValueError, TypeError):
                    delay = 2 ** (attempt+2)
        except (URLError, TimeoutError):
            if attempt == 3:
                raise
            delay = 2 ** (attempt+2)
        if cancelled.wait(max(1, delay)):
            raise InterruptedError("Adquisició SIMBAD cancel·lada")
    raise RuntimeError("SIMBAD no respon")


def query(adql, cancelled, *, base=BASE, allowed_hosts=None, user_agent="TerraLab3D/SIMBAD-batches-1"):
    from threading import Event
    from functools import partial
    fetch = partial(request, user_agent=user_agent)
    hosts = allowed_hosts or ("simbad.harvard.edu", "simbad.cfa.harvard.edu")
    job_url = None
    try:
        job_url, payload = fetch(base+"async", cancelled, data=urlencode({
            "REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "votable/td",
            "MAXREC": BATCH_ROWS, "QUERY": adql, "EXECUTIONDURATION": 1080,
        }).encode())
        if urlsplit(job_url).hostname not in hosts or "/async/" not in urlsplit(job_url).path:
            job_url = None
            raise ValueError("TAP ha retornat una ubicació de treball inesperada")
        fetch(job_url+"/phase", cancelled, data=b"PHASE=RUN")
        deadline = time.monotonic()+1200
        while time.monotonic() < deadline:
            _, phase = fetch(job_url+"/phase", cancelled)
            state = phase.decode().strip()
            if state == "COMPLETED":
                _, result = fetch(job_url+"/results/result", cancelled)
                xml = ET.fromstring(result)
                statuses = [e.get("value") for e in xml.findall(".//{*}INFO") if e.get("name")=="QUERY_STATUS"]
                if "OVERFLOW" in statuses:
                    raise PartitionTooLarge("El lot arriba al límit MAXREC")
                return result
            if state in ("ERROR", "ABORTED"):
                _, job = fetch(job_url, cancelled)
                xml = ET.fromstring(job)
                detail = "; ".join((e.text or "") for e in xml.findall(".//{*}errorSummary/{*}message"))
                raise ValueError("Treball TAP "+state+": "+detail[:500])
            if cancelled.wait(5):
                raise InterruptedError("Adquisició SIMBAD cancel·lada")
        raise TimeoutError("SIMBAD ha esgotat el temps d'espera del treball")
    finally:
        if job_url and "/async/" in job_url:
            try:
                # Eliminar el treball propi també interromp l'execució remota pendent.
                fetch(job_url, Event(), method="DELETE")
            except (OSError, ValueError):
                pass  # UWS acostuma a respondre 303 al DELETE; no es repeteix.
