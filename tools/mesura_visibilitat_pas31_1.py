"""Prova d'integració i mesura de la consulta de visibilitat del catàleg OpenNGC."""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import time
from datetime import datetime, timedelta, timezone

from terralab3d.application.apparent_trajectory import ApparentTrajectorySampler
from terralab3d.application.deep_sky_coordinator import DeepSkyCoordinator
from terralab3d.application.fixed_sky_visibility import FixedSkyVisibilityQuery, FixedSkyVisibilityRequest
from terralab3d.domain.solar_system.models import ScientificObserver
from terralab3d.domain.time.engine import AstronomicalEngine
from terralab3d.domain.visibility.fixed_catalog_index import FixedCatalogIndex
from terralab3d.domain.visibility.models import ObservableFamily, ObservableObject
from terralab3d.domain.visibility.sidereal_coverage import AzimuthSector, swept_equatorial_bounds
from terralab3d.infrastructure.adapters.ngc_catalog.adapter import NgcCatalogAdapter

START = datetime(2026, 12, 3, 20, tzinfo=timezone.utc)
OBSERVER = ScientificObserver(41.15, 1.10, 300.0)


def elapsed_ms(start: float) -> float:
    return round((time.perf_counter() - start) * 1000, 3)


def peak_rss() -> int | None:
    try:
        import resource
    except ImportError:
        return None
    import sys
    value = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return value // 1024 if sys.platform == "darwin" else value


async def real() -> dict:
    adapter = NgcCatalogAdapter(None)  # La consulta només necessita el CSV local.
    coordinator = DeepSkyCoordinator(adapter)
    start = time.perf_counter()
    catalog = adapter.load_fixed_visibility_catalog()
    cold_index_ms = elapsed_ms(start)
    start = time.perf_counter()
    assert adapter.load_fixed_visibility_catalog() is catalog
    warm_index_ms = elapsed_ms(start)
    cases = {}
    for key, sectors, minutes in (
        ("nord-oest", (AzimuthSector(307, 327),), 36),
        ("cel-complet", (), 12),
    ):
        request = FixedSkyVisibilityRequest(
            OBSERVER, 1, START, START + timedelta(minutes=minutes),
            sectors, sample_count=4, use_terrain_horizon=False,
        )
        results = {}
        timings = {}
        for label, exhaustive in (("indexada", False), ("exhaustiva", True)):
            query = FixedSkyVisibilityQuery(ApparentTrajectorySampler(None))
            start = time.perf_counter()
            result = await coordinator.query_visibility(query, request, exhaustive=exhaustive)
            cold = elapsed_ms(start)
            start = time.perf_counter()
            again = await coordinator.query_visibility(query, request, exhaustive=exhaustive)
            assert result == again
            timings[label] = {
                "fred_ms": cold, "calent_ms": elapsed_ms(start),
                "candidats": result.candidate_count, "trajectories": result.trajectory_count,
                "objectes_confirmats": len(result.objects), "pic_rss_kib": peak_rss(),
            }
            results[label] = result.objects
        assert results["exhaustiva"] == results["indexada"], key
        cases[key] = {"sense_diferencies": True, **timings}
    return {
        "cataleg_sha256": catalog.version, "registres": len(catalog.objects),
        "index_fred_ms": cold_index_ms, "index_calent_ms": warm_index_ms,
        "casos": cases, "pic_rss_kib": peak_rss(),
    }


def synthetic(size: int) -> dict:
    start = time.perf_counter()
    rows = (
        ObservableObject(
            str(i), ObservableFamily.COORDINATE, str(i),
            right_ascension_deg=(i * 137.50776405) % 360,
            declination_deg=math.degrees(math.asin(2 * (i + 0.5) / size - 1)),
        )
        for i in range(size)
    )
    index = FixedCatalogIndex(rows, version=f"sintetic-{size}")
    index_ms = elapsed_ms(start)
    data = {}
    lst = AstronomicalEngine().local_sidereal_angle_deg(START, OBSERVER.longitude_deg)
    for name, sector in (
        ("nord-oest", AzimuthSector(307, 327)), ("cel-complet", AzimuthSector(0, 360)),
    ):
        bounds = tuple(swept_equatorial_bounds(OBSERVER.latitude_deg, lst, 9.0, -0.6, (sector,)))
        start = time.perf_counter()
        selected = index.candidates(bounds)
        data[name] = {"consulta_ms": elapsed_ms(start), "candidats": len(selected)}
    return {"registres": size, "index_ms": index_ms, "casos": data, "pic_rss_kib": peak_rss()}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sintetic", type=int, default=0, metavar="REGISTRES")
    args = parser.parse_args()
    result = synthetic(args.sintetic) if args.sintetic > 0 else asyncio.run(real())
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
