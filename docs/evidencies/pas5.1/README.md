# Integritat del camp estel·lar

La fita vigent és el [selector SIMBAD/Gaia/Combinat](selector-catalegs.md), amb Baixar a les files i selecció automàtica segons disponibilitat. La [descàrrega per lots i magnitud configurable](lots-simbad.md) ha instal·lat 40.811 registres fins a V ≤ 8, amb 40.416 fonts SIMBAD residents. La [recerca de capacitat de l'API](capacitat-api-simbad.md) conserva els límits mesurats i el recompte dels candidats per ampliar la cobertura. Les seccions anteriors al selector conserven les mesures de les polítiques i versions històriques.

Origen `cd816278483970dff98cecf7eb6f9eba8cc46054`. L'[escenari fixat](../../reference-scenarios/stellar-catalog-integrity.json) adopta el 15 de desembre de 2025 perquè Orió és visible al sud-est a l'hora de la incidència. Les comparacions utilitzen el mateix instant, càmera, resolució i DPR. Per a les posicions de control arrodonides a 0,001° reservem 12″ per arrodoniment, moviment propi i diferències entre fotocentre i component. Per a V de control, 0,25 mag en fonts estables i comprovació de banda i referència en variables o sistemes de fotometria integrada. La projecció de control admet 2 píxels. Registrem temps per percentils, sense imposar un pressupost nou després de mesurar.

## Llindar previ de reconciliació

El control amb els 7.927 identificadors exactes compartits amb la consulta Gaia DR3 del servei ARI dona, després de propagar SIMBAD a J2016.0, residus de 0,070″ al P99, 0,824″ al P99,9 i 2,786″ de màxim. Adoptem un sòl de 0,25″, fins a 3″ segons la incertesa publicada i el moviment propi absent. Si hi ha més d’un candidat o la font queda dins el marge exterior sense complir la tolerància, registrem ambigüitat. La tesel·la històrica i la consulta DR3 tenen 62.723 files cadascuna, però només 22.914 identificadors enters en comú. Preservem els enters de cada origen. Les correspondències astromètriques no transformen un ID local discrepant en un ID DR3.

## Oracle i codi d'origen

Al commit consultat, el [coordinador](https://github.com/ArcadiaLliure/TerraLab/blob/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d/TerraLab/data/star_data_coordinator.py) fusiona tesel·les, elimina identificadors positius repetits i gestiona expulsions. El [lector](https://github.com/ArcadiaLliure/TerraLab/blob/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d/TerraLab/data/catalogs/star_catalog.py) incorpora fonts sense Gaia. El [port de cons](https://github.com/ArcadiaLliure/TerraLab/blob/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d/TerraLab/data/star_catalog_store.py) i el [manifest](https://github.com/ArcadiaLliure/TerraLab/blob/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d/TerraLab/data/tile_manifest.py) mantenen el subconjunt profund. El [renderer](https://github.com/ArcadiaLliure/TerraLab/blob/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d/TerraLab/render/stars_renderer.py) té índex per magnitud i prefiltre instrumental. El [gestor](https://github.com/ArcadiaLliure/TerraLab/blob/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d/TerraLab/data/layer_manager.py) registra les fonts. La ruta històrica `scene/plans/stars.py` retorna 404 en aquest commit.

REUSE del manifest, consultes de con, índex de pick i bridge. EXTRACT de la decisió científica a domini. ADAPT dels batches, resolutor, cerca, coordinador, gestor i shader. DISCARD del generador pseudoaleatori i de la llista de cerca amb ID manuals. REWRITE del catàleg base. NEW de l'adquisició, manifest i informe de cobertura SIMBAD.

El binari històric SHA-256 `19211e2f80c37be484fec8881ab4f9427bf8587995e23435aef17059ab694ad0` conté 8.951 registres. Inclou (83,858°, −5,910°) i (88,596°, −1,202°) per les entrades comentades com Alnilam i Saiph. El mínim del general Gaia local de 62.723 files és G=1,731607. L'adaptador antic comparava les magnituds manuals amb aquest valor, independentment de la posició o identitat.

## Incidència de biblioteca local

El 30 de novembre de 2026, la biblioteca configurada contenia `data/sky/gaia` (62.723 fonts), però no `data/sky/simbad/catalog.zip`. No cal cap directori genèric `stars`: els adaptadors resolen Gaia i SIMBAD als seus directoris propis. El snapshot local verificat s'ha instal·lat a la ruta esperada, sense afegir dades al repositori. La còpia té 804.443 bytes i SHA-256 `69d2ad5f85bd2965d8700cd1a5578363e0e24fc5ebd433d784047adb61fdb452`; el checksum del contingut normalitzat és `74189b0b7f63a67ec4115dd8a43112d923edf99d915e9518d0909d798cfcba83`.

Amb l'arrel resolta pel punter habitual de l'usuari, `read_snapshot()` i `FallbackStarCatalogAdapter.load_simbad()` retornen 8.306 fonts; `GaiaStarCatalogAdapter.load_general_catalog()` retorna 62.723. El gestor local registra `sky.stars.simbad::johnson-v65` com a `READY`. L'entrypoint oficial, arrencat des del worktree `simbad_stars`, ha respost HTTP 200. La instància anterior s'havia iniciat abans de disposar del snapshot a l'arrel seleccionada; cal recarregar la pàgina amb el servidor reiniciat.

## Prova manual amb la biblioteca preparada

La versió integrada vigent és al directori habitual `F:/Python/TerraLab3D`, branca `integration/navegacio-simbad`. La [fita de biblioteca i profunditat](biblioteca-profunditat/README.md) actualitza els controls Gaia, els recomptes complets i les proves de magnitud superior a 8; les mesures anteriors d'aquest registre es conserven com a evidència històrica.

La versió vigent permet SIMBAD, Gaia o Combinat, amb Combinat inicial quan hi ha tots dos. En aquest equip, el punter de biblioteca de l'usuari resol `I:\TerraLab`, que conté els catàlegs SIMBAD i Gaia, les capes del terreny i VIIRS. Per arrencar el codi d'aquesta branca amb la biblioteca habitual en una sessió de PowerShell executeu:

```powershell
Set-Location F:/Python/TerraLab3D
Remove-Item Env:TERRALAB_DATA_ROOT -ErrorAction SilentlyContinue
Remove-Item Env:TERRALAB_STATE_ROOT -ErrorAction SilentlyContinue
python tools/run_terralab3d.py
```

Obriu l'URL local que anuncia el procés. A **Cel → Camp estel·lar** apareix **Combinat** i **62.943** fonts. Desplegueu el combo per veure les tres opcions i els dos Baixar. SIMBAD mostra **40.416** fonts i Gaia **62.723**. Atureu el rellotge i seleccioneu 2025-12-15 22.35 UTC a 41,212403° N i 0,807272° E. Orienteu la vista a 142,1° d'azimut i 31,6° d'altitud amb un camp horitzontal de 67,7°. Cerqueu Alnilam, cliqueu el punt i consulteu la banda i l'origen a l'inspector. En una instal·lació nova, el [manual](../../MANUAL.md) explica l'adquisició al gestor.

## Verificació històrica del mode exclusiu SIMBAD

El 30 de novembre de 2026 s'ha verificat l'entrypoint de `F:\Python\TerraLab3D-simbad` amb la biblioteca habitual i Gaia general ja instal·lat. El navegador rep `effectiveSource: simbad`, 8.306 registres SIMBAD d'entrada, zero fonts Gaia i 8.142 fonts residents després d'excloure 138 components i 26 registres per qualitat o transitoris. Orió conserva cerca, senyal al framebuffer, picking de les vuit identitats i fotometria V. La recàrrega reprodueix el mateix hash del buffer (`03ccb185c2697c0c`) en 2.088 ms. S'han mesurat P50 6,2 ms i P95 9,0 ms en 60 frames; són una mostra, no una prova sostinguda de memòria.

- `node frontend/src/tests/stellar_integrity.browser.mjs URL simbad-exclusiu docs/evidencies/pas5.1`: superat. [Mesures i picking](simbad-exclusiu.json) · [Orió](simbad-exclusiu.png) · [Traçat](simbad-exclusiu-tracat.png) · [Inspector](simbad-exclusiu-inspeccio.png).
- `node frontend/src/tests/simbad_only.browser.mjs URL docs/evidencies/pas5.1`: superat. Confirma Gaia instal·lat al gestor, SIMBAD exclusiu en `eye`, `camera` i `telescope`, i cap recurs `stars:deep:camera`, també després de demanar profunditat V=12. [Modes](simbad-exclusiu-modes.json) · [Panell del catàleg](simbad-exclusiu-cataleg.png).
- `PYTHONPATH=backend/src python -m pytest -q backend/tests/test_simbad_step51.py backend/tests/test_observation_step19.py backend/tests/test_galactic_step10.py`: 31 superades i una fallada inicial de preparació de la nova fixture (faltava crear el directori Gaia). Després de corregir la fixture, `python -m pytest -q backend/tests/test_simbad_step51.py::test_simbad_exclusiu_amb_gaia_instal_lat`: una superada. El control impedeix construir l'adaptador Gaia, verifica cerca i picking SIMBAD, refresc, absència de profunditat i camp buit quan falta SIMBAD.

Aquestes mesures corresponen a l'ordre del 30 de novembre. L'aclariment de l'1 de desembre substitueix el valor per defecte exclusiu pel selector amb disponibilitat real. Les proves `simbad_only` i l'escenari `simbad-exclusiu` ara seleccionen SIMBAD explícitament. Les proves de descàrrega íntegra no s'han repetit en aquesta fita; no s'han descarregat nous catàlegs.

Els tres scripts de navegador modificats passen `node --check`. Els validadors `python tools/validate_docs.py` i `python tools/check_doc_links.py` continuen informant, respectivament, de les 13 incidències documentals i els sis enllaços trencats previs dels passos 7.1/7.2; cap afecta els documents modificats en aquesta fita.

## Mostra i conciliació històrica

Les mesures combinades següents corresponen al snapshot inicial V ≤ 6,5. Es conserven com a traçabilitat; el [selector actual](selector-catalegs.md) usa la biblioteca ampliada fins a V ≤ 8 i té recomptes diferents.

L'adquisició del 29 de novembre de 2026 comprèn 100 fonts amb V ≤ 2,5, 429 amb 2,5 < V ≤ 4 i 7.777 amb 4 < V ≤ 6,5. Falten 19 mesures B. Els 24 sectors de la mateixa àrea contenen de 230 a 603 objectes. La consulta de control compta 32.505 fonts més entre 6,5 i 8. La selecció exigeix fotometria V publicada, de manera que la densitat varia amb la cobertura bibliogràfica. Els informes contenen les consultes, els recomptes per regió i tipus i la comparació independent amb 339 entrades IAU-CSN.

| Biblioteca | Gaia | SIMBAD | Per ID | Per posició | Suplements | Ambigües | Components exclosos SIMBAD / Gaia | Qualitat o transitoris exclosos | Residents |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| [SIMBAD](ciencia-simbad.json) | 0 | 8.306 | 0 | 0 | 8.142 | 0 | 138 / 0 | 26 | 8.142 |
| [SIMBAD + DR3](ciencia-dr3.json) | 62.723 | 8.306 | 7.827 | 122 | 88 | 105 | 138 / 118 | 26 | 62.693 |
| [SIMBAD + Gaia local històric](ciencia-legacy.json) | 62.723 | 8.306 | 2.897 | 4.961 | 90 | 194 | 138 / 122 | 26 | 62.691 |

Una coincidència ocupa una sola fila resident. La reconciliació reserva els identificadors i les posicions dels components exclosos també per a les consultes profundes. Per als sistemes amb fotometria integrada es consideren les relacions explícites de SIMBAD. Si falten i el sistema està classificat com a múltiple, es demana concordança de la designació A/B, la posició del component principal i la suma de flux. Els casos ambigus queden comptats fora del suplement.

L'entrada antiga combinada més pròxima a Alnilam era a 1.462,97″ i la d'Alnitak a 736,17″. Saiph ja tenia una font Gaia a 0,02″ de la referència. Els set membres principals d'Orió tenen en DR3 combinat residus respecte d'IAU ≤ 0,070″ i |ΔV| ≤ 0,16 mag. Les tres separacions del cinturó difereixen del control independent en 0,067″ o menys. El navegador ha localitzat vuit identitats, ha mesurat el seu senyal diferencial al framebuffer i les ha seleccionades amb el ratolí. Els traçats s'han mantingut fixos. [Camp antic](antic.png) · [SIMBAD](simbad.png) · [Combinat amb traçats](simbad-gaia-tracat.png) · [Inspector](simbad-gaia-inspeccio.png) · [Vídeo de picking](navegacio-picking.webm)

En les altres deu constel·lacions s'ha verificat identitat i flux al píxel de 34 estrelles en escenaris estacionals, inclosos Escorpí i Creu del Sud a latitud −32°. Gamma Cassiopeiae s'ha identificat per la designació SIMBAD. Els tretze controls brillants addicionals tenen contrast amb IAU en l'informe, inclosos els quatre que ja són membres d'un grup. En tot el conjunt IAU, el combinat DR3 identifica unívocament dins de 12″ 310 de 339 referències, de les quals 296 també compleixen |ΔV| ≤ 0,25 mag. Entre els grups de referència, Meissa difereix en 0,27 mag, Albireo en 0,29, Algieba en 0,38, Shaula en 0,45 i Castor en 0,40. L'informe indica el tipus, el bibcode i la qualitat de V per revisar el sistema, el component i l'època de la mesura. [Informe científic](ciencia-dr3.json) · [Projeccions verificades](simbad-gaia.json)

## Mesures del navegador i del procés

Windows, Ryzen 5 5600X, RTX 3060 instal·lada, Chrome sense finestra, WebGL amb SwiftShader permès. El controlador exposa `WebKit WebGL`. La prova d'Orió utilitza 1.280 × 760, DPR 1 i 60 intervals de frame. La memòria gràfica de la taula suma les mides dels atributs de les geometries estel·lars. El temps de reconnexió inclou la recàrrega de la pàgina i la verificació del hash al navegador. Cada fila és una execució.

| Escenari | P50 / P95 de frame (ms) | Draw calls | Bytes del bridge general | Bytes d'atributs | Reconnexió (ms) |
|---|---:|---:|---:|---:|---:|
| [Origen històric](antic.json) | 5,7 / 11,9 | 495 | 1.694.304 | sense mesura | sense mesura |
| [SIMBAD](simbad.json) | 6,6 / 9,7 | 495 | 219.836 | 260.544 | 1.384 |
| [SIMBAD + DR3](simbad-gaia.json) | 5,9 / 7,4 | 495 | 1.692.712 | 2.006.176 | 2.317 |
| [SIMBAD + Gaia històric](instrumental.json) | 9,2 / 11,4 | 495 | 1.692.660 | 2.006.112 | 1.973 |

En DR3, el clic fins a la selecció confirmada ha trigat 42,7–58,2 ms. El catàleg general s'ha transmès zero vegades durant els 60 frames de cada mostra. El procés d'auditoria DR3 ha dedicat 112,3 ms a SIMBAD, 19,9 ms a Gaia i 149,2 ms a reconciliar-los. La seva RSS al final era de 106,6 MiB. Els temps de l'auditoria corresponen a lectura local i càlcul en Python.

El telescopi ha donat un camp circular de 2,5°. En càmera, amb el general històric i les seves tesel·les, s'han rebut 66.435 fonts profundes sense truncament, amb límit fotogràfic estimat de 16,54. En tornar a ull nu, el recurs profund s'ha alliberat. Amb una tesel·la Gaia local ja verificada, el gestor ha passat de SIMBAD a SIMBAD + Gaia sense recàrrega i s'ha observat l'esdeveniment `dispose` de la geometria anterior. [Telescopi](telescopi.png) · [Càmera](camera-profunda.png) · [Canvi de catàleg](gestor/canvi-de-font.webm)

Amb VIIRS 2024 i el perfil DEM actiu, la segmentació ha trobat 27 components estel·lars visibles a Barcelona, 446 a Torroja i 558 a Amitges. També s'ha comprovat l'ordre de contrast en mode Bortle manual 1, 4, 7 i 9. [Mesures de WebGL](visibilitat/mesures-webgl.json) · [Barcelona](visibilitat/automatic-barcelona.png) · [Amitges](visibilitat/automatic-amitges.png)

## Reproducció, incidències i límits

- `python -m pytest backend/tests -q` amb la biblioteca científica preparada va donar 295 proves superades. Després dels canvis de cerca i de compatibilitat de constel·lacions, `python -m pytest -q backend/tests/test_simbad_step51.py backend/tests/domain/test_search_engine.py backend/tests/test_constellations_step23.py` n'ha superat 21. Les fixtures artificials de 5.1 són exclusives dels tests. Un primer entorn sense kernels lunars i un segon amb els índexs VIIRS fora de l'arrel validada van fallar. La còpia local dels recursos vàlids va permetre executar les proves.
- `npm.cmd --prefix frontend run build` i `npm.cmd --prefix frontend test` han passat. `npm.cmd --prefix frontend run typecheck` dona els mateixos onze errors que a l'origen, als tests d'atmosfera i a la importació del tipus de terreny de GroundLights.
- `python tools/run_stellar_browser.py BIBLIOTECA simbad`, `simbad-gaia` o `instrumental` inicia l'entrypoint oficial i Chrome. El test estacional espera la matriu sideral efectiva. En SIMBAD sol també ha calgut aplicar la pose després de la cerca per evitar capturar una càmera encara en moviment. Les captures i els JSON publicats corresponen a les execucions superades. Per a VIIRS, useu `--test viirs_contrast.browser.mjs` i definiu `TERRALAB_VIIRS_EVIDENCE_DIR`.
- La prova de descàrrega íntegra del gestor va obtenir IAU i SIMBAD, però no va concloure la descàrrega Gaia dins la finestra de la prova. La prova de canvi de font amb la tesel·la local va passar. Per repetir-la en una biblioteca de proves que només contingui SIMBAD, definiu `TERRALAB_VERIFY_GAIA_INSTALL=1`, `TERRALAB_TEST_CACHED_GAIA` amb el directori verificat del general i executeu el llançador amb `--test navigation_sky.browser.mjs`. Es copien el manifest i la tesel·la al directori de proves amb creació exclusiva.
- `python tools/generate_simbad_star_catalog.py --archive ORIGINALS --replay --output DESTI.zip` ha reproduït el ZIP byte a byte. El SHA-256 del ZIP és `69d2ad5f85bd2965d8700cd1a5578363e0e24fc5ebd433d784047adb61fdb452` i el del contingut normalitzat és `74189b0b7f63a67ec4115dd8a43112d923edf99d915e9518d0909d798cfcba83`. L'auditoria es pot reproduir amb `python tools/audit_stellar_integrity.py DESTI.zip IAU-CSN.txt GAIA_HISTORIC informe.json --gaia GAIA_DR3`.
- A l'entrega queden oberts el contrast científic dels cinc residus, els límits globals de cobertura, una prova conjunta de crepuscle i picking sota relleu, la comparació a diferents DPR, la regressió visual específica de documents antics i una mesura sostinguda de memòria després de múltiples reemplaçaments. La prova d'unitat cobreix versions obsoletes.
- `python tools/validate_docs.py` informa de 13 incidències prèvies del bloc 7.1/7.2, entre les quals els sis enllaços que també detecta `python tools/check_doc_links.py`. El validador genèric de la skill `plan` dóna 50 incidències mecàniques a la documentació del projecte. El validador del repositori reconeix les dependències del Pas 5.1.

Les captures i els vídeos són representacions produïdes amb dades de SIMBAD del CDS, Strasbourg, i Gaia d'ESA/DPAC segons la biblioteca indicada. La compilació SIMBAD es publica sota ODbL 1.0. El snapshot normalitzat i la combinació amb Gaia es mantenen locals mentre es revisen els drets dels continguts individuals. La branca distribueix les eines, consultes i mesures agregades. [Atribucions del projecte](../../../README.md) · [Condicions del CDS](https://cds.unistra.fr/legals/) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
