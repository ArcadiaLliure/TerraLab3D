# Orió — contrast del fons i color estel·lar

Fita del [Pas 19.1](../../../tasques/completat/pas19.1-apilat-fotografic.md), 02/12/2026. Base `9c49de9`, branca `apilat-fotografic`. Abast confirmat pel propietari: **estrelles i fons**, sense incorporar nebulositat detallada de M42 i Running Man. Les fotos aportades orienten el contrast, els nuclis compactes i el color; no se'n coneixen els paràmetres de captura/revelat i no permeten un calibratge fotomètric absolut.

## Diagnòstic i mapa de transformació

| Component | Comportament anterior verificat | Canvi i oracle | Tolerància |
| --- | --- | --- | --- |
| Punt de negre | `B−3σ`, amb B conegut; la diferència positiva s'estirava i deixava un vel gris | Restar B en revelat. Conservar senyal lineal, soroll i fons difús addicional | ROI lineal idèntica abans/després |
| Corba de color | Asinh independent a cada canal; les proporcions RGB variaven fins i tot lluny del blanc | Asinh de luminància Rec.709, factor comú RGB; combinació RGB blend quan un canal sortiria de gamut, segons [Siril](https://siril.readthedocs.io/en/stable/processing/stretching.html), consultat el 02/12/2026 | Error absolut GPU–CPU <5·10⁻⁵; error de cromaticitat <5·10⁻⁵ dins del gamut |
| Saturació | Un fons retallat podia passar pel punt de negre | No restar/revelar B quan B ja arriba al sostre del detector | Un fons saturat continua a blanc |
| PSF, catàleg i NGC | Flux/ales de referència i passada d'anotacions de la fita Plèiades | REUSE: no es canvien fotons, filtres, posicions, mides de PSF ni traç NGC | Mateixes fonts i zero píxels de diferència als marcadors |

`CameraImageRenderer` continua sent una passada de presentació posterior a la suma de llum lineal. L'estirament conserva `clamp(0,12/σ_subpresa,1,10000)`; no s'ha augmentat per obtenir aquest resultat. No hi ha canvis al model Python, contractes, selecció de dades, resposta a ull nu ni V2. La nova referència Siril consta també al **README principal**, dins de Crèdits i Llicències. No s'incorporen imatges ni extractes de catàlegs nous.

## Escenari repetible i dades

Entrypoint oficial, estat de proves separat `.runtime-apilat`, biblioteca vàlida `I:/TerraLab`. Servidor de proves a `http://127.0.0.1:21288`; la prova no modifica la instància habitual de l'usuari ni admet missatges de descàrrega/esborrat.

- 02/12/2026 21:00:00 UTC, temps pausat, ubicació local de les preferències (41,2124033° N, 0,8072722° E).
- Centre ICRS RA=83,82°, Dec=−5,15°, entre M42 i NGC 1977; FOV de vista 2,6°, sensor 1,85°×1,23°, rotació 0° i seguiment.
- APS-C, 729,574084 mm, f/1,8, ISO800, **29×30 s = 870 s**. Obertura equivalent 405,3 mm: aquest és l'escenari del simulador, no una inferència sobre l'equip de la foto aportada.
- Bortle4, catàleg combinat, Via Làctia difusa activada, Planck i NGC ocults per mesurar l'estrella/fons.
- Mateix model: 1,0509131·10¹⁰ e⁻ per font V=0 i subpresa, B=102,55259 e⁻/píxel, σ de la mitjana=2,02189 e⁻, guany8, saturació a 6250 e⁻, PSF σ=1,410832 píxels de sensor. Límit estimat20,785; disponibilitat local per banda continua sent SIMBAD V≤8 / Gaia G≤15.
- Consulta profunda **2.211 fonts**, sense truncament. No és un recompte de deteccions sobre la imatge. L'auditoria també compara 58 registres brillants V≤9 de la finestra RA[82,5°,85°], Dec[−6°,−4,3°]: posicions i magnituds invariants en activar/desactivar el revelat dins de cada vista. Els informes publiquen només el recompte i l'empremta d'aquest conjunt, evitant distribuir-ne l'extracte.

La captura s'espera fins a `deepCatalog.state=ready` després de cada mutació. La primera versió exploratòria de la fixture capturava un snapshot transitori `idle` tot i conservar el recurs; es va corregir l'espera i repetir la línia base. Els fitxers `abans-*` vigents són la repetició amb consulta completada.

L'empremta inclou el recurs de cada connexió i coordenades projectades: comprova la invariància **dins** del recorregut. Un intent addicional d'exigir-ne igualtat entre execucions diferents ha fallat i no s'utilitza com a prova d'identitat entre connexions. La comparació entre versions utilitza les dades físiques del snapshot, el recompte i els píxels de la ROI lineal.

## Resultats del framebuffer real

ROI central interior al sensor; el fons es mesura ocultant temporalment les fonts puntuals, amb el mateix mapa difús i la mateixa llavor de soroll. Luminància sobre RGB de pantalla, escala 0–255; no són electrons ni mesures de la foto externa.

| Mesura | Abans | Després Chromium | Després Firefox |
| --- | ---: | ---: | ---: |
| Mediana del fons revelat | 24,2824 | 2,0016 | 2,0016 |
| P90 del fons revelat | 29,2728 | 10,0128 | 10,0128 |
| Mitjana del fons revelat | 23,8666 | 3,5261 | 3,5261 |
| P99 de la imatge amb estrelles | 154,4012 | 153,8968 | 153,8968 |
| Mediana de la imatge lineal amb estrelles | 34,0722 | 34,0722 | 34,0722 |

La ROI visible de la captura lineal és idèntica píxel a píxel abans/després: SHA256 dels bytes RGB `4f5f6830acf5c1071078274b2c86dccfc0b89baa92e2b7349d556f4c63bc75ac`, retall `[341,317,797,689]` de les captures 1440×1000. El contrast millora en retirar el pedestal. Les ales individuals i els nuclis compactes continuen sent els de la PSF existent; no s'ha afegit un filtre de nitidesa, desenfocament global ni resplendor a totes les fonts.

![Abans: pedestal gris i estirament independent dels canals](abans-chrome-revelat.png)

![Després: fons més fosc i cromaticitat estel·lar preservada](despres-chrome-revelat.png)

[Informe abans](abans-chrome.json), [informe Chromium](despres-chrome.json), [informe Firefox](despres-firefox.json), [captura Firefox](despres-firefox-revelat.png). Els FPS del HUD durant lectures síncrones del framebuffer no són un benchmark de navegació.

## Proves executades

```text
cd frontend
node src/tests/orion.browser.mjs http://127.0.0.1:21288 abans ../docs/evidencies/pas19.1/orio chrome
npm run build
node src/tests/orion.browser.mjs http://127.0.0.1:21288 despres ../docs/evidencies/pas19.1/orio chrome
node src/tests/orion.browser.mjs http://127.0.0.1:21288 despres ../docs/evidencies/pas19.1/orio firefox
npx esbuild src/tests/camera_develop.gpu.ts --bundle --format=iife --outfile=.test-dist/camera_develop.gpu.js
node src/tests/camera_develop.browser.mjs chrome ../docs/evidencies/pas19.1/orio/revelat-gpu-chrome.json
node src/tests/camera_develop.browser.mjs firefox ../docs/evidencies/pas19.1/orio/revelat-gpu-firefox.json
npx esbuild src/tests/ngc_overlay.gpu.ts --bundle --format=iife --outfile=.test-dist/ngc_overlay.gpu.js
node src/tests/ngc_overlay.browser.mjs chrome ../docs/evidencies/pas19.1/orio/ngc-chrome.json
node src/tests/ngc_overlay.browser.mjs firefox ../docs/evidencies/pas19.1/orio/ngc-firefox.json
npm run typecheck
cd ..
python -X utf8 tools/validate_docs.py
python -X utf8 tools/check_doc_links.py
```

- Tres recorreguts reals superats, sense errors JS/consola; dades lineals i fonts invariants.
- En recollir el log del servidor privat s'ha observat un `ConnectionResetError: WinError 10054` d'`asyncio._ProactorBasePipeTransport._call_connection_lost` a les 21:52:40, després de tancar un navegador de prova. No ha interromput les consultes posteriors ni les proves, però no es declara resolt en aquesta fita del compositor.
- [GPU Chromium](revelat-gpu-chrome.json) i [GPU Firefox](revelat-gpu-firefox.json): **80 casos per motor**, càmera/telescopi, DPR 1/2, N=1/29, fons normal/saturat, blanc/blau/vermell i retall. Oracle CPU en doble precisió sobre la lectura lineal real de cada píxel: error màxim **2,945·10⁻⁷**, error de cromaticitat màxim **6,143·10⁻⁷**. Els píxels fora del sensor queden invariants. La mitjana verda del fons revelat del banc baixa de 0,0072295 a 0,0013460 en apilar 29; no s'ha eliminat el soroll residual.
- [NGC Chromium](ngc-chrome.json) i [NGC Firefox](ngc-firefox.json): 8 casos per motor, zero píxels alterats pel revelat, traç 1,5–2 CSS incloent antialiàsing, restauració de capes i fons correcta.
- Build superat. Typecheck conserva els mateixos **11 errors previs** d'`atmosphere_renderer.test.ts` i `GroundLightsLayerRenderer.ts`; cap error nou als fitxers d'aquesta fita.
- Validador documental: **13 incidències prèvies** (estructura, metadades i dependències de 7.1/7.2). Validador d'enllaços: els mateixos **6 enllaços trencats previs**, fora dels documents d'aquesta fita. Cap incidència nova.
- No s'han repetit suites backend ni les 288 integrals de PSF ja superades: no han canviat el model, el perfil ni el shader estel·lar. No s'ha baixat SIMBAD, Gaia ni cap panorama.

## Límits i continuació

Aquest és un calibratge **relatiu de presentació**, no una equivalència certificada amb la fotografia. La referència inclou emissió i contrast local de nebuloses que el mapa difús de resolució aproximada 1,4° no proporciona. Per decisió expressa no s'amplia aquesta fita a nebulositat detallada.

El detector genèric, els pesos/amplades òptiques, la radiància relativa ESO, l'SNR espacial del fons, les traces saturades i el benchmark global continuen amb els límits del Pas 19.1. No s'ha mesurat el guany fotogràfic real de la imatge aportada ni s'ha canviat la fotometria per igualar-ne arbitràriament el recompte. El pas es conserva a `pendent/`; punt general 7.1-D i estat parcial 5.1 preservats.
