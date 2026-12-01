# Integració de navegació, terreny i catàlegs estel·lars

> **Estat:** verificació en curs. Integració autoritzada pel propietari l'1 de desembre de 2026; no es fusiona a `main`.

## Orígens i preservació

- Base comuna: `cd816278483970dff98cecf7eb6f9eba8cc46054` (`main`, sense avançar).
- Navegació: `04d007f`, branca `feature/navegacio-terreny`, a `F:/Python/TerraLab3D`. Conserva els 71 fitxers modificats o nous que eren locals, incloses les evidències i l'especificació inicial de 5.1. És un punt de preservació; no certifica de nou les mesures històriques.
- Catàlegs: `dbb3684`, branca `simbad_stars`, a `F:/Python/TerraLab3D-simbad`, sense modificar.
- Integració: branca `integration/navegacio-simbad`, a `F:/Python/TerraLab3D-integracio`.

La fusió ha tingut dos conflictes documentals: inventari i add/add de l'especificació 5.1. L'inventari conserva el quadtree i la navegació del primer origen i els modes de catàleg del segon. L'especificació inicial del worktree de navegació no tenia avenços propis; s'adopta la versió executada de SIMBAD, conservant l'original al commit de navegació. També es corregeixen tres referències internes de 5.1 que encara descrivien l'antiga política exclusiva SIMBAD.

El codi compartit s'ha combinat sense conflicte textual i s'ha revisat: l'arrencada conserva el streaming de tessel·les i els catàlegs; el bridge conserva els dos contractes; `StarFieldRenderer` conserva fotometria, validació binària i horitzó geomètric; el HUD conserva coordenades/altura de vol i inspector amb bandes/procedència. `navigation_sky.browser.mjs` admet els catàlegs seleccionables i selecciona SIMBAD explícitament en el recorregut opcional de baixada que ho requereix.

## Versió executable

```powershell
Set-Location F:/Python/TerraLab3D-integracio
$env:TERRALAB_DATA_ROOT = 'I:/TerraLab'
$env:TERRALAB_STATE_ROOT = (Join-Path (Get-Location) '.runtime-integracio')
python -X utf8 tools/run_terralab3d.py
```

El llançador fixa el paquet Python a aquest worktree. Les dades existents s'utilitzen a `I:/TerraLab`; l'estat i les preferències de prova viuen al directori ignorat `.runtime-integracio`. `frontend/node_modules` és una junction local al directori ja instal·lat del worktree SIMBAD; no s'han canviat dependències ni descarregat catàlegs. En un checkout nou cal preparar les dependències habituals.

L'URL és la que imprimeix el servidor; en la primera arrencada ha estat `http://127.0.0.1:14398`. Si el port és ocupat, el servidor publica un altre port. Comproveu el commit al títol de la pestanya per distingir instàncies.

## Proves executades

Amb `PYTHONPATH=backend/src` i `TERRALAB_DATA_ROOT=I:/TerraLab`:

```powershell
python -m pytest -q backend/tests/test_star_catalog_selection.py backend/tests/test_simbad_step51.py backend/tests/test_simbad_batches.py backend/tests/test_horizon_step15.py backend/tests/test_terrain_tiles.py backend/tests/test_trajectory_visibility_step22.py backend/tests/test_observation_step19.py backend/tests/test_constellations_step23.py backend/tests/domain/test_search_engine.py
```

100 superades en 7,63 s. Inclouen catàlegs/reconciliació, tiles, horitzó i curvatura, trajectòries, observació, cerca i constel·lacions.

Des de `frontend/`, s'han compilat amb esbuild i executat les nou suites `navigation`, `terrain_goto`, `dem_terrain_layer`, `horizon_step15`, `star_visuals`, `observation_step19`, `constellation_step23`, `tracking_resolver` i `tracking_precision`: totes superades. Les cinc primeres informen respectivament de 28, 34, 51, 35 i 15 comprovacions superades.

`npm run typecheck` manté els mateixos 11 errors previs de `atmosphere_renderer.test.ts` i `GroundLightsLayerRenderer.ts`, sense errors nous dels contractes integrats. El bundler de l'aplicació ha compilat.

## Comprovacions pendents d'aquesta integració

- [ ] Selector al navegador i canvi de catàleg en observació instrumental.
- [ ] Vol, acceleració, aterratge al punt actual, Goto i reutilització de tessel·les amb DEM real.
- [ ] Trajectòria solar a terra/en altura i horitzó geomètric sense DEM.
- [ ] Navegació nocturna/diürna, selecció i coherència d'oclusió/picking amb els catàlegs reals.
- [ ] Validadors documentals, estat Git final i publicació de les branques de preservació/integració.

La integració no tanca els criteris científics pendents del [Pas 5.1](../../tasques/pendent/pas5.1-cataleg-estellar-simbad.md), ni amplia l'abast de [navegació i terreny](../navegacio-cel/README.md). Les atribucions i els límits de redistribució es mantenen al [README principal](../../../README.md); no s'incorporen datasets al repositori.
