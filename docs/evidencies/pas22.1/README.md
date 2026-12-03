# Pas 22.1 · Motor compartit de franges

Entorn: Linux, Python 3.12, base `main` `f08baa4`. No s'ha canviat el pont V2 ni el frontend.

- Origen: `ApparentTrajectorySampler.sample_visibility` ja mostreja, refina i classifica trajectòries.
- Transformació: el lot captura una vegada el perfil i projecta les franges, sense reescriure el mostreig ni la classificació. Una mostra no disponible no allarga una franja confirmada.
- Destí: la selecció habitual manté la trajectòria V2; el lot retorna franges UTC, estat, procedència, qualitat i tolerància sense geometria de render.

## Reproducció

```bash
python -m pytest -q backend/tests/test_trajectory_visibility_step22.py backend/tests/test_horizon_step15.py backend/tests/test_fixed_sky_visibility_step31_1.py
npm --prefix frontend test
npm --prefix frontend run build
```

La línia base tenia 51 proves dirigides superades. El lot i la consulta afegeixen regressions per posició/cota, perfil de reserva, oclusió interior, absència de dades, cancel·lació i equivalència amb el càlcul individual. La bateria frontend, inclosa la regressió del pas 22, i la compilació frontend han passat.

## Límit

La paritat està contrastada amb proves automatitzades. No es declara homologació del recorregut visual de selecció amb DEM instal·lat: no s'ha pogut completar aquesta comprovació al núvol. Les dades de terreny de les proves dirigides són sintètiques.

## Comprovació del pont real i bateria general

Amb l'entrada oficial `tools/run_terralab3d.py`, dues peticions a `/ws` de la trajectòria d'M42 del 3 de desembre de 2026 reprodueixen les mateixes sortides/postes per a les dues posicions, abans i després del canvi. El resultat normalitzat és [el mateix en ambdós casos](trajectoria-pont-v2.json). Per reproduir-lo, envia `frontend_ready`, `set_observer_location` per cada posició del JSON i `request_apparent_trajectory` amb `observable={objectId: "NGC1976", family: "deep_sky", rightAscensionDeg: 83.822, declinationDeg: -5.39}`, interval UTC `2026-12-03T00:00:00Z` a `2026-12-04T00:00:00Z`, `sampleCount=48`, `resolution="detailed"` i `horizonMode="astronomical"`.

La bateria general Python (arrels de dades i usuari en una ubicació escrivible) dona **356 superades, 24 omeses i una fallada**: `test_moon_step8_5.py::test_out_of_range_and_missing_orientation_keep_step8_moon`. La mateixa fallada s'ha reproduït separadament a la base sense aquests canvis; no s'ha modificat res del pas lunar.
