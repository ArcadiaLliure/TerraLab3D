"""Construeix un inventari ACS/HRC CLEAR a partir de capçaleres FLT i JPL Horizons."""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
import time
from urllib.parse import urlencode
from urllib.request import urlopen

from astropy.io.fits import Header
from astropy.time import Time

SOURCE = "https://ssd.jpl.nasa.gov/api/horizons.api"


def fits_header(data: bytes, start: int):
    for offset in range(start,len(data),80):
        if data[offset:offset+8] == b"END     ":
            end = offset+80
            return Header.fromstring(data[start:end].decode("ascii"),sep=""), (end+2879)//2880*2880
    raise ValueError("Capçalera FITS incompleta: falta la targeta END")


def read_observation(path):
    data = path.read_bytes()
    primary, offset = fits_header(data,0)
    science, _ = fits_header(data,offset)
    mode = tuple(primary[k] for k in ("INSTRUME","DETECTOR","FILTER1","FILTER2"))
    if mode != ("ACS","HRC","CLEAR1S","CLEAR2S") or not 200 <= primary["EXPTIME"] <= 250:
        return None
    if science.get("EXTNAME") != "SCI" or science.get("EXTVER") != 1:
        raise ValueError(f"{path.name}: primera extensió no és SCI,1")
    utc = Time((primary["EXPSTART"]+primary["EXPEND"])/2,format="mjd",scale="utc").isot
    return {"utc":utc,"proposal":primary["PROPOSID"],"exposureS":primary["EXPTIME"],
            "orientat":science["ORIENTAT"],"width":science["NAXIS1"],"height":science["NAXIS2"],
            "cd":[[science[f"CD{i}_{j}"] for j in (1,2)] for i in (1,2)],
            "crval":[science[f"CRVAL{i}"] for i in (1,2)],
            "crpix":[science[f"CRPIX{i}"]-1 for i in (1,2)]}


def parse_ephemeris(text):
    """Llegeix capçalera i files junts per evitar dependre de columnes opcionals."""
    heading, rows = text.split("$$SOE\n",1)
    headings = [line for line in heading.splitlines() if "ObsSub-LAT" in line]
    if len(headings) != 1:
        raise ValueError("Taula Horizons sense una capçalera inequívoca")
    fields = [col.strip() for col in next(csv.reader(headings))]
    cols = {}
    prefixes = {"ra":"R.A.","dec":"DEC","latitude":"ObsSub-LAT","polePa":"NP.ang",
                "solarAu":"r","observerAu":"delta","phase":"S-T-O"}
    for key, prefix in prefixes.items():
        matches = [i for i,f in enumerate(fields) if f == prefix or (
            key in ("ra","dec") and f.startswith(prefix))]
        if len(matches) != 1:
            raise ValueError(f"Columna Horizons ambigua o absent: {prefix}")
        cols[key] = matches[0]
    result = {}
    for record in csv.reader(rows.split("$$EOE",1)[0].splitlines()):
        utc = Time.strptime(record[0].strip(),"%Y-%b-%d %H:%M:%S.%f",scale="utc").isot
        result[utc] = {key:float(record[i]) for key,i in cols.items()}
    return result


def query_batch(utc):
    params = {"format":"text","COMMAND":"'799'","CENTER":"'500@399'","EPHEM_TYPE":"'OBSERVER'",
              "QUANTITIES":"'1,14,17,19,20,24'","TIME_DIGITS":"'FRACSEC'","CSV_FORMAT":"'YES'",
              "ANG_FORMAT":"'DEG'","EXTRA_PREC":"'YES'",
              "TLIST":" ".join("'"+t.replace("T"," ")+"'" for t in utc)}
    url = f"{SOURCE}?{urlencode(params)}"
    for attempt in range(3):
        try:
            with urlopen(url,timeout=45) as response:
                return parse_ephemeris(response.read().decode())
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def group_exposure_windows(members):
    """Separa finestres cronològiques d'una mateixa visita MAST.

    No és un identificador orbital oficial: el criteri evita ajuntar dos
    blocs separats per l'ocultació de la Terra o spans superiors a 65 minuts.
    """
    blocks = []
    for row in sorted(members, key=lambda row:row["utc"]):
        utc = Time(row["utc"],scale="utc")
        if (not blocks or (utc-Time(blocks[-1][-1]["utc"])).sec > 45*60
                or (utc-Time(blocks[-1][0]["utc"])).sec > 65*60):
            blocks.append([])
        blocks[-1].append(row)
    return blocks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("header_directory",type=Path,
                        help="Fitxers de capçalera MAST amb els HDU primari i SCI,1 complets (p. ex., bytes 0–46079)")
    args = parser.parse_args()
    output, groups = {}, {}
    for path in sorted(args.header_directory.glob("*.fits")):
        observation = read_observation(path)
        if observation is None:
            continue
        root = path.stem.removesuffix("_flt")
        if len(root) != 9 or not root.isalnum() or root in output:
            raise ValueError(f"Nom de producte HST no vàlid o duplicat: {path.name}")
        output[root] = observation
        groups.setdefault(root[:6],[]).append(observation)
    if not output:
        raise ValueError("Cap capçalera d'exposició ACS/HRC CLEAR admesa")
    windows = {}
    for visit, group in groups.items():
        blocks = group_exposure_windows(group)
        for i, block in enumerate(blocks,1):
            name = visit if len(blocks)==1 else f"{visit}.{i}"
            windows[name] = block
    midpoints = {name:group[len(group)//2]["utc"] for name,group in windows.items()}
    dates = sorted(set(midpoints.values()))
    ephemerides = {}
    for start in range(0,len(dates),15):
        ephemerides.update(query_batch(dates[start:start+15]))
    for name, group in windows.items():
        mid = midpoints[name]
        for observation in group:
            observation.update(stackGroup=name, geometryUtc=mid, **ephemerides[mid])
    print(json.dumps(output,indent=2,allow_nan=False))


if __name__ == "__main__":
    main()
