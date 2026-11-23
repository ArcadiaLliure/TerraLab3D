"""Ajust XOCL amb el VIIRS instal·lat. Requereix SciPy només per a l'assaig."""

import json
import sys
from pathlib import Path

import numpy as np
from pyproj import Geod
from scipy.optimize import least_squares

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend" / "src"))
from terralab3d.domain.light_pollution.viirs_index import spatial_emission_index
from terralab3d.infrastructure.adapters.light_pollution.emission_field import RasterGroundEmissionField


# Coordenades de la taula 1 (campanya 2023); medianes de la taula 2 (2024).
# El darrer camp agrupa estacions veïnes per a la validació per blocs.
STATIONS = (
    ("Observatori del Montsec", 42.05169, 0.72969, 21.77, "montsec"),
    ("Amitges", 42.59679, 0.98448, 21.75, "pirineu"),
    ("Comes de Rubió", 42.40719, 1.24198, 21.63, "pirineu"),
    ("Parc Astronòmic del Montsec", 42.02444, 0.73611, 21.63, "montsec"),
    ("Saldes", 42.22871, 1.73784, 21.32, "saldes"),
    ("Montseny", 41.77934, 2.35802, 20.86, "montseny"),
    ("Cap de Creus", 42.32312, 3.16623, 20.63, "creus"),
    ("Observatori de l'Ebre", 40.82085, 0.49248, 19.94, "ebre"),
    ("Lleida", 41.61578, 0.61573, 18.38, "lleida"),
    ("Sabadell", 41.55011, 2.09050, 18.07, "metropolita"),
    ("Barcelona", 41.38472, 2.11800, 17.61, "metropolita"),
)
TORROJA = ("Torroja", 41.21746, 0.81820, 21.29, "extern")
NATURAL_SQM = 22.0
INDEX_UNIT = 1e10


def predict(index, log_amplitude, exponent):
    return NATURAL_SQM - 2.5 * np.log10(1 + np.exp(log_amplitude) * (index / INDEX_UNIT) ** exponent)


def fit(index, observed):
    return least_squares(
        lambda p: predict(index, *p) - observed,
        x0=(-2, 1), bounds=([-30, 0.01], [25, 8]),
    ).x


def scores(error):
    return dict(bias=float(error.mean()), mae=float(abs(error).mean()), rmse=float(np.sqrt((error**2).mean())))


def evaluate_grid(field):
    geod = Geod(ellps="WGS84")
    candidates = {}
    for factor, radii in ((1, (8, 15, 25, 32)), (32, (25, 60, 120, 180)),
                          (128, (60, 120, 180)), (512, (120, 180))):
        for _, lat, lon, _, _ in (*STATIONS, TORROJA):
            cells = field.radius(lat, lon, max(radii) * 1000, factor=factor, max_cells=50_000)
            _, _, distance = geod.inv(
                [lon] * len(cells), [lat] * len(cells),
                [cell.centroid_lon_deg for cell in cells], [cell.centroid_lat_deg for cell in cells],
            )
            samples = tuple((d, c.emission_proxy, c.valid_area_m2, c.full_area_m2)
                            for d, c in zip(distance, cells, strict=True))
            for radius in radii:
                for scale in (0.75, 1, 1.5, 2.5, 4, 10, 30, 60):
                    index, coverage = spatial_emission_index(samples, support_m=radius * 1000, scale_m=scale * 1000)
                    candidates.setdefault((factor, radius, scale), []).append((index, coverage))
    return candidates


def assess(candidates):
    observed = np.array([s[3] for s in STATIONS])
    groups = np.array([s[4] for s in STATIONS])
    results = []
    for (factor, radius, scale), rows in candidates.items():
        if min(coverage for _, coverage in rows[:-1]) < .999999:
            continue
        values = np.array([value for value, _ in rows])
        index = values[:-1]
        loo = []
        blocks = np.empty(len(index))
        for i in range(len(index)):
            train = np.arange(len(index)) != i
            loo.append(predict(index[i], *fit(index[train], observed[train])))
        for group in set(groups):
            train = groups != group
            blocks[~train] = predict(index[~train], *fit(index[train], observed[train]))
        fit_full = fit(index, observed)
        predicted = predict(values, *fit_full)
        results.append(dict(
            factor=factor, radius_km=radius, scale_km=scale,
            amplitude=float(np.exp(fit_full[0])), exponent=float(fit_full[1]),
            index=values.tolist(), sqm=predicted.tolist(), loo_sqm=loo, block_sqm=blocks.tolist(),
            loo=scores(np.array(loo) - observed), block=scores(blocks - observed),
            fit=scores(predicted[:-1] - observed),
        ))
    return sorted(results, key=lambda row: row["block"]["rmse"])


def nested_block_validation(candidates):
    """Torna a triar el nucli sense veure el bloc de prova exterior."""
    observed = np.array([s[3] for s in STATIONS])
    groups = np.array([s[4] for s in STATIONS])
    block_names = np.unique(groups)
    best_by_block = {}
    predictions = np.empty(len(STATIONS))
    for held_out in block_names:
        outer_train = groups != held_out
        found = []
        for candidate in candidates:
            index = np.array(candidate["index"][:-1])
            residuals = np.empty(len(STATIONS))
            for validation in block_names[block_names != held_out]:
                inner_test = groups == validation
                inner_train = outer_train & ~inner_test
                residuals[inner_test] = predict(index[inner_test], *fit(index[inner_train], observed[inner_train])) - observed[inner_test]
            found.append((scores(residuals[outer_train])["rmse"], candidate, index))
        _, best, index = min(found, key=lambda row: row[0])
        best_by_block[held_out] = [best[k] for k in ("factor", "radius_km", "scale_km")]
        predictions[~outer_train] = predict(index[~outer_train], *fit(index[outer_train], observed[outer_train]))
    return dict(scores=scores(predictions - observed), predictions=predictions.tolist(), kernels=best_by_block)


if __name__ == "__main__":
    field = RasterGroundEmissionField.from_configured_library()
    candidates = assess(evaluate_grid(field))
    print(json.dumps(dict(source_sha256=field.source_sha256, stations=(*STATIONS, TORROJA),
                          candidates=candidates, nested=nested_block_validation(candidates)), ensure_ascii=True, indent=2))
