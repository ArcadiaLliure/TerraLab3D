# Integració de navegació, terreny i catàlegs estel·lars

> **Estat:** integració funcional verificada amb els controls descrits, disponible per a prova manual del propietari. Autoritzada l'1 de desembre de 2026; no es fusiona a `main` ni es declara completat el Pas 5.1.

## Orígens i preservació

- Base comuna: `cd816278483970dff98cecf7eb6f9eba8cc46054` (`main`, sense avançar).
- Navegació: `04d007f`, branca `feature/navegacio-terreny`. Consolida els 71 fitxers modificats o nous que eren locals a `F:/Python/TerraLab3D`, incloses les evidències i l'especificació inicial de 5.1. És un punt de preservació; no certifica de nou les mesures històriques.
- Catàlegs: `dbb3684`, branca `simbad_stars`, a `F:/Python/TerraLab3D-simbad`, sense modificar.
- Integració: branca `integration/navegacio-simbad`, preparada i provada a `F:/Python/TerraLab3D-integracio`. Després de verificar-la, es deixa seleccionada al directori habitual `F:/Python/TerraLab3D`; el worktree de comprovació queda al mateix commit, amb HEAD separat.

La fusió ha tingut dos conflictes documentals: inventari i add/add de l'especificació 5.1. L'inventari conserva el quadtree i la navegació del primer origen i els modes de catàleg del segon. L'especificació inicial del worktree de navegació no tenia avenços propis; s'adopta la versió executada de SIMBAD, conservant l'original al commit de navegació. També es corregeixen tres referències internes de 5.1 que encara descrivien l'antiga política exclusiva SIMBAD.

El codi compartit s'ha combinat sense conflicte textual i s'ha revisat: l'arrencada conserva el streaming de tessel·les i els catàlegs; el bridge conserva els dos contractes; `StarFieldRenderer` conserva fotometria, validació binària i horitzó geomètric; el HUD conserva coordenades/altura de vol i inspector amb bandes/procedència. `navigation_sky.browser.mjs` admet els catàlegs seleccionables i selecciona SIMBAD explícitament en el recorregut opcional de baixada que ho requereix.

## Versió executable

```powershell
Set-Location F:/Python/TerraLab3D-integracio
$env:TERRALAB_DATA_ROOT = 'I:/TerraLab'
$env:TERRALAB_STATE_ROOT = (Join-Path (Get-Location) '.runtime-integracio')
python -X utf8 tools/run_terralab3d.py
```

El llançador fixa el paquet Python a aquest worktree. Les dades existents s'utilitzen a `I:/TerraLab`; l'estat i les preferències de prova viuen al directori ignorat `.runtime-integracio`. Al worktree de comprovació, `frontend/node_modules` és una junction local al directori ja instal·lat del worktree SIMBAD; no s'han canviat dependències ni descarregat catàlegs. En un checkout nou cal preparar les dependències habituals.

Per a l'ús manual final, des de `F:/Python/TerraLab3D` amb `integration/navegacio-simbad` seleccionada, executeu `python tools/run_terralab3d.py`. Sense les variables de prova, l'aplicació reutilitza l'apuntador de biblioteca i les preferències habituals de l'usuari. No cal fusionar a `main` per executar la versió conjunta.

L'URL és la que imprimeix el servidor; en la primera arrencada ha estat `http://127.0.0.1:14398`. Si el port és ocupat, el servidor publica un altre port. Comproveu el commit al títol de la pestanya per distingir instàncies.

## Proves executades

Amb `PYTHONPATH=backend/src` i `TERRALAB_DATA_ROOT=I:/TerraLab`:

```powershell
python -m pytest -q backend/tests/test_star_catalog_selection.py backend/tests/test_simbad_step51.py backend/tests/test_simbad_batches.py backend/tests/test_horizon_step15.py backend/tests/test_terrain_tiles.py backend/tests/test_trajectory_visibility_step22.py backend/tests/test_observation_step19.py backend/tests/test_constellations_step23.py backend/tests/domain/test_search_engine.py
```

100 superades en 7,63 s. Inclouen catàlegs/reconciliació, tiles, horitzó i curvatura, trajectòries, observació, cerca i constel·lacions.

Des de `frontend/`, s'han compilat amb esbuild i executat les nou suites `navigation`, `terrain_goto`, `dem_terrain_layer`, `horizon_step15`, `star_visuals`, `observation_step19`, `constellation_step23`, `tracking_resolver` i `tracking_precision`: totes superades. Les cinc primeres informen respectivament de 28, 34, 51, 35 i 15 comprovacions superades.

`npm run typecheck` manté els mateixos 11 errors previs de `atmosphere_renderer.test.ts` i `GroundLightsLayerRenderer.ts`, sense errors nous dels contractes integrats. El bundler de l'aplicació ha compilat.

## Comprovacions d'aquesta integració

- [x] Selector al navegador i canvi de catàleg en observació instrumental.
- [x] Vol, acceleració, aterratge al punt actual, Goto i reutilització de tessel·les amb DEM real.
- [x] Trajectòria solar a terra/en altura i horitzó geomètric sense DEM.
- [x] Navegació nocturna/diürna i selecció de cel profund amb els catàlegs reals; control d'oclusió/picking al frontend.
- [x] Regressió de píxel i picking d'Orió amb el renderer i l'horitzó integrats.
- [x] 34 fonts de les altres deu constel·lacions de referència, amb identificació i senyal al píxel projectat.
- [x] Validadors documentals; es conserven únicament les incidències prèvies de 7.1/7.2.
- [ ] Prova manual del propietari sobre la versió conjunta; no és substituïda pels controls automàtics.

La integració no tanca els criteris científics pendents del [Pas 5.1](../../tasques/completat/pas5.1-cataleg-estellar-simbad.md), ni amplia l'abast de [navegació i terreny](../navegacio-cel/README.md). Les atribucions i els límits de redistribució es mantenen al [README principal](../../../README.md); no s'incorporen datasets al repositori.

## Resultats del navegador sobre `d17807a`

Les proves s'executen seqüencialment sobre l'entrypoint oficial i l'estat de prova separat; no es barregen mutacions de dues proves al mateix servidor.

- `node frontend/src/tests/star_catalog_selector.browser.mjs URL docs/evidencies/integracio-navegacio-simbad`: superada. Combinat inicial automàtic, SIMBAD 40.416, Gaia 62.723, Combinat 62.943; teclat, recàrrega i peticions Baixar interceptades sense xarxa TAP. [Estats](selector-catalegs.json) · [Combo](selector-catalegs-combinat.png).
- `node frontend/src/tests/star_catalog_instrumental.browser.mjs URL docs/evidencies/integracio-navegacio-simbad`: superada. 16.297 fonts profundes abans del canvi, zero en SIMBAD i 16.299 després de tornar a Combinat. El camp segueix el temps de la sessió; els dos recomptes profunds no són un benchmark amb instant fix. Esc dins del combo conserva càmera i no hi ha errors JavaScript. [Estats](selector-instrumental.json).
- `TERRALAB_FLIGHT_TEST_URL=URL`, `TERRALAB_FLIGHT_EVIDENCE_DIR=docs/evidencies/integracio-navegacio-simbad`, `node frontend/src/tests/terrain_tiles.browser.mjs`: superada. Primera selecció de tessel·les en 4.589 ms, aterrament amb les mateixes coordenades horitzontals i altura de terreny +1,7 m; Goto completat. La vista elevada conserva 160 tessel·les visibles en set escales, pas mínim 20 m, reutilització de 312 entrades i 72 de noves; màxim un enviament per clau. Cobertura local 34,6%, informada com a parcial. És una passada amb cau calent. [Registre](terreny-tesselles.txt) · [Aterratge](aterratge-mateixa-posicio.png) · [LOD en vol](lod-vol-tessel-les.png).
- `TERRALAB_NAV_TEST_URL=URL`, `TERRALAB_NAV_EVIDENCE_DIR=docs/evidencies/integracio-navegacio-simbad`, `TERRALAB_EXPECT_REVISION=d17807a`, `node frontend/src/tests/navigation_sky.browser.mjs`: superada. Mart visible, M31 seleccionat, píxel de terreny diürn RGBA 55/66/54/255, perfil a 43° de 12,47° a −2,38° després de pujar i Bortle 7 a Lleida. Reubicar torna la càmera a l'origen. [Registre](navegacio-cel.txt) · [M31](seleccio-m31.png) · [Terreny diürn](vol-diurn-dem.png) · [Lleida](lleida-viirs-automatic.png).
- Amb les variables `TERRALAB_FLIGHT_*` anteriors, `node frontend/src/tests/flight_horizon.browser.mjs`: superada sobre un servidor reiniciat a Torroja. Horitzó de −0,578° a terra a −2,391° en pujar 6.100 m; sortida solar de 06.54.14,609 a 06.43.31,249 UTC i posta de 16.32.25,524 a 16.43.08,884 UTC, el 23 de novembre de 2026. La malla es conserva durant el desplaçament cap a Organyà; a 0° N / 0° E sense DEM, el límit geomètric és −2,320°. [Registre](vol-horitzo.txt) · [Vol distant](organya-vol-dem-150km.png) · [Sense DEM](curvatura-sense-dem.png).
- `node frontend/src/tests/stellar_integrity.browser.mjs URL integracio-combinat docs/evidencies/integracio-navegacio-simbad`: superada per a les vuit identitats d'Orió, selecció al píxel, inspector, centrat/seguiment i resync. 62.943 fonts, buffer d'1.699.464 bytes amb hash verificat `5a9732dd4f54c00a`, zero retransmissions durant la mostra, P50/P95 de 5,9/14,9 ms en 60 frames i resync en 3.763 ms. És una mostra amb escenari fixat, no una prova sostinguda de memòria. [Mesures](integracio-combinat.json) · [Picking](estrelles-picking.txt) · [Orió](integracio-combinat.png) · [Traçat](integracio-combinat-tracat.png) · [Inspector](integracio-combinat-inspeccio.png).
- `node frontend/src/tests/stellar_integrity.browser.mjs URL simbad-gaia docs/evidencies/integracio-navegacio-simbad`: superada. Repeteix Orió i verifica les 34 fonts dels escenaris estacionals d'UMa, UMi, Cas, Cyg, Tau, Leo, Sco, Cru, Aur i Gem. Manté el hash i zero retransmissions durant la mostra; aquesta segona passada dona P50/P95 de 6,7/46,5 ms i resync en 2.271 ms. Es registra també el P95 més alt, sense atribuir-li una causa ni certificar estabilitat sostinguda. [Mesures per font](simbad-gaia.json) · [Registre](constellacions-referencia.txt) · [Gravació de picking](navegacio-picking.webm) · [Camp](simbad-gaia.png) · [Traçat](simbad-gaia-tracat.png) · [Inspector](simbad-gaia-inspeccio.png).

El servidor ha registrat una excepció de callback `ConnectionResetError: WinError 10054` després del tancament d'una connexió de prova. Les proves han acabat amb codi 0 i el servidor ha continuat responent; no s'ha alterat el gestor global d'excepcions per ocultar el missatge.

Els validadors documentals conserven les 13 incidències estructurals i els sis enllaços trencats previs de 7.1/7.2; cap afecta la integració.

## Lliurament al directori habitual

La branca integrada s'ha deixat seleccionada a `F:/Python/TerraLab3D`, amb l'arbre net. Les branques `feature/navegacio-terreny` i `integration/navegacio-simbad` s'han publicat; `simbad_stars` conserva `dbb3684` i `main` conserva `cd81627`, també al remot. El commit de fusió `d17807a` té com a pares `04d007f` i `dbb3684`; `8c1fafd` afegeix les evidències sense canviar el codi provat.

El primer push d'integració ha mostrat un missatge intern d'escriptura d'un pack al servidor, tot i acabar amb codi 0. S'ha comprovat la referència amb `git ls-remote`, repetit el push amb resultat `Everything up-to-date` i llegit el commit `8c1fafd` per l'API Git de GitHub, que ha retornat el tree i el pare correctes. La publicació no s'ha donat per bona només pel primer missatge.

L'entrypoint oficial s'ha arrencat des del directori habitual sense les variables de prova, amb el punter de biblioteca i les preferències de l'usuari. Una comprovació final a Chrome ha confirmat HTTP 200, títol `TerraLab3D · 8c1fafd`, Combinat automàtic, 62.943 estrelles, 212 tessel·les residents i els dos Baixar al desplegable, sense errors JavaScript. El primer intent d'aquesta comprovació va fallar perquè la canonada PowerShell→Node convertia el punt volat del text esperat en `?`; el títol real era correcte. S'ha repetit amb l'escapament Unicode explícit i ha passat. Aquest registre documental no modifica el codi validat.
