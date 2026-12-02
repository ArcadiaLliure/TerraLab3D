# Seguiment sideral, PSF i continuïtat de càmera

Correcció del [Pas 5.1](../../../tasques/pendent/pas5.1-cataleg-estellar-simbad.md), 2 de desembre de 2026. Base `739ffef`, branca `integration/navegacio-simbad`, directori habitual `F:/Python/TerraLab3D`. Amplia la [primera correcció fotogràfica](../camera-fotografia/README.md); no crea un worktree ni modifica `main`.

## Causes i transformació

| Component | Causa verificada | Comportament vigent |
|---|---|---|
| `ObservationModeController` | Seguiment només si hi havia un objecte seleccionat. Sense selecció, la casella només alterava la PSF. | Captura RA/Dec del centre visible i reutilitza `FocusTrackingController` / `TrackingTargetResolver` per moure l'objectiu cada frame. |
| `FocusTrackingController` / `CameraRigImpl` | S'alineava el camp sense conservar-ne l'orientació inicial; caminar imposava roll=0 cada frame. | Offset inicial de rotació, derotació sideral i conservació de la rotació instrumental en caminar. Pan reancora; zoom conserva la coordenada; desactivar la muntura fixa l'orientació actual. |
| Clau de consulta profunda | Contenia azimut/altitud: seguir una estrella produïa claus noves contínuament. | Configuració instrumental més desplaçament del centre **equatorial** dins d'un marge cobert. La muntura seguida manté un centre equatorial estable. |
| Renovació del camp | `disposeResource()` abans del debounce i de la consulta. | Retenció fins a validar/construir la nova versió i canvi síncron abans del frame següent. Un resultat complet buit sí que retira el recurs; canviar de catàleg també invalida les dades anteriors. |
| Backend de profunditat | Substituïa el radi sol·licitat pel radi estricte del sensor i perdia el marge. | `deep_query_radius()` conserva el radi del sensor més dues vegades `max(0,02°, 2,5% del radi)`, amb límit de 180°. |
| Composició estel·lar | Retall individual a blanc i suma sobre fons ja codificat en sRGB. Un fons gris feia saturar encara més el nucli i aplanava el perfil. | Target lineal persistent FP16; suma física de llum, corba de visualització una sola vegada i codificació sRGB final. Marc/HUD després de la passada. |

No s'ha reduït arbitràriament el flux ni s'ha canviat la fotometria V2, el catàleg, les bandes o els límits de descàrrega. La PSF angular de referència es conserva: la mida en pantalla depèn del FOV i del senyal individual. El perfil no té un disc opac com a forma base.

## Perfil i saturació

El nucli és la PSF gaussiana del detector de referència projectada. Per a fonts que superen la saturació de pantalla, un halo de presentació redistribueix fins a l'1% del flux amb una gaussiana tres vegades més ampla. La fracció és zero per a les fonts febles i augmenta amb el pic individual; les dues components estan normalitzades. Punts i traces utilitzen aquesta mateixa descomposició. És una aproximació visual declarada, no una calibració d'òptica, dispersió o blooming d'un sensor comercial.

Després de sumar fonts i fons en lineal, cada canal usa la corba fixa següent: `y=x` fins a 0,1; per sobre, `y=0,1+0,9·(x−0,1)/(0,9+x−0,1)`. Té peu lineal i espatlla suau, evita retallar separadament cada estrella i conserva gradients al nucli de les brillants. No s'adapta a l'histograma, no apila preses i no canvia fotons, SNR o detecció científica. La UI ja no etiqueta la imatge com a captura sense processar: explicita la corba de visualització. Hi ha protecció numèrica per evitar que un desbordament FP16 es converteixi en un punt negre.

**Els paràmetres aportats importen:** 10.000 mm / f1,8 = **5.555,6 mm d'obertura**, no un teleobjectiu de pocs centímetres. A 500 s i ISO 800, les fonts brillants de la biblioteca G≤15 poden saturar; no seria físicament coherent forçar-les totes a un píxel. Tampoc es poden inventar les fonts febles de les fotografies quan no consten al catàleg local. El panell mostra obertura equivalent i cobertura SIMBAD V / Gaia G per separat del límit V calculat del detector. Les fotografies apilades aportades només orienten l'aspecte del perfil estel·lar; no calibren flux o exposició.

Fonts primàries consultades: [Three.js, RenderTarget](https://threejs.org/docs/pages/RenderTarget.html), codi local de Three.js 0.179 per a l'espai lineal dels render targets, i [STScI, CCD Operation and Feasibility Considerations](https://hst-docs.stsci.edu/stisihb/chapter-7-feasibility-and-detector-performance/7-3-ccd-operation-and-feasibility-considerations) per distingir saturació del pou i del guany. No s'adopten els valors del detector Hubble. Les atribucions són també al README principal; no canvia la llicència del codi.

## Referència i toleràncies

Entry point `python tools/run_terralab3d.py`, dades locals vàlides, Combinat, observador 41,212403° / 0,807272°, `2026-02-12T19:21:00Z`, Bortle 1, atmosfera activa, APS-C, focal 10.000 mm, f/1,8, ISO 800, exposició 500 s. Pose inicial azimut 250,4°, altitud 51,3°, FOV horitzontal 0,152°. L'hora de la captura del propietari no fixa inequívocament tots els controls ambientals; la prova usa Bortle 1 explícit i no assumeix que el fons gris de la captura sigui un error per si mateix.

El temps visual s'estabilitza abans de fixar la pose de referència. Durant 6,5 s de rellotge real a velocitat 60×, la muntura ha de moure azimut/altitud i compensar rotació. Es mesuren tant projecció CPU com **centroide estel·lar llegit del framebuffer**, amb fons sostret. Tolerància ≤0,5 píxels CSS; zero frames sense el recurs profund en seguiment, zoom i recanvi amb camp solapat. El zoom visual no ha de consultar novament. També es verifica una renovació instrumental a 8.000 mm i 12 s de muntura fixa amb el temps a 1×: pose constant i consultes periòdiques sense buidatge.

## Resultats i evidències

- [Abans, Chromium](abans-chrome.json): seguiment activat sense selecció, càmera immòbil; deriva projectada **9.315,8 px** i **220/509 frames** sense recurs profund. Zoom: 12 frames sense recurs i una consulta nova.
- [Després, Chromium](despres-chrome.json): lectura GPU del centroide **0,0023 px** de deriva; zero frames sense recurs en el tram de seguiment i en el zoom, zero consultes pel zoom. Renovació instrumental i muntura fixa sense buidatge, mantenint azimut, altitud i rotació.
- [Després, Firefox](despres-firefox.json): mateixa matriu de proves, lectura GPU i toleràncies; el registre conté els valors reals de la passada vàlida. Les proves de navegador s'executen seqüencialment perquè la configuració científica del servidor és global.
- [GPU Chromium](psf-chrome.json) i [GPU Firefox](psf-firefox.json): mateixa resposta. Perfil feble sobre fons lineal 0,2: `[153,144,131,124,121,121,121,121]`; brillant: `[253,252,248,233,186,126,122,121]` a radis 0/1/2/3/4/6/9/12 px. Hi ha gradient de nucli i halo individual, sense disc blanc pla. La font extrema que excedeix FP16 continua saturada i no desapareix.
- La conservació d'energia **abans** de la corba de pantalla continua dins del 6% exigit —error observat <1%— per a magnituds 10/11, punts/traces i DPR 1/2. Picking de fixture admissible, exclusió exterior del sensor i exclusió sota SNR: superats. Aquesta prova no afirma flux lineal després d'una corba de visualització no lineal.
- [Regressió instrumental de 250 mm](instrumental-chrome.json): quatre configuracions, ISO/exposició/seguiment, formulari i salt temporal amb muntura fixa superats; zero senyal estel·lar fora del sensor i cap error de shader. La muntura es desactiva explícitament per provar un salt de temps amb objectiu fix.
- [Canvi de fonts](selector-instrumental.json): s'ha de consultar la passada seqüencial vàlida; SIMBAD sol retira el recurs Gaia, i Combinat recupera profunditat local. No s'han adquirit dades noves.

![Camp estret abans de la correcció](abans-chrome-camp-estret.png)

![Camp estret amb composició lineal i seguiment sideral](despres-chrome-camp-estret.png)

Els recomptes residents inclouen el marge de consulta i no equivalen a estrelles visibles dins del rectangle. En el camp estret corregit hi ha 28 fonts profundes residents en l'arrencada de referència; no s'han afegit fonts sintètiques. La biblioteca local conserva el manifest Gaia SHA-256 `f780322cade0661cf4a40c3fdf1c5c774cc46f04769226444639d4b176cbf05f`.

## Recursos, rendiment i límits

`CameraImageRenderer` pertany a `ThreeSceneHostImpl`. El target s'assigna en entrar a càmera, es reutilitza entre frames, canvia de mida només amb el drawing buffer, es recrea després de restaurar context i es disposa amb l'host. La prova real observa **un target i zero redimensionaments** durant els canvis de FOV; estimació color+profunditat **9.740.880 bytes** a la resolució de prova. No es creen recursos GPU per frame. El test aïllat reutilitza un target de 786.432 bytes entre les tres exposicions. S'utilitza l'extensió FP16 als dos navegadors provats; sense ella el codi degrada a composició lineal de 8 bits, sense acreditar rang HDR.

La passada HDR afegeix un target i un quad, no catàlegs ni consultes per frame. Les mètriques d'interval i latència de la regressió de 250 mm consten al JSON; els recomptes de frames del test de continuïtat no són una mesura de temps GPU pur. No es dedueix una millora de rendiment entre les dues GPU diferents utilitzades pels navegadors. Context loss físic, tots els perfils de monitor i observadors independents simultanis no s'han homologat en aquesta fita. Es conserva l'abast parcial general del Pas 5.1.

## Proves i incidències

Backend: `python -X utf8 -m pytest backend/tests/test_reference_camera.py backend/tests/test_observation_step19.py -q` — **24 superades**, inclòs el marge del con estret. Frontend: `camera_tracking`, `observation_step19`, `tracking_resolver`, `tracking_precision`, `star_visuals` (**26**), `star_trails` (**69**) i navegació (**28**) superats. Esbuild i validador d'esquelet superats. `typecheck` conserva els **11 errors previs**; no hi ha errors nous dels fitxers modificats. La validació documental conserva les incidències prèvies de 7.1/7.2, sense ampliar l'abast per corregir-les.

```text
cd frontend
npx esbuild src/tests/camera_tracking.test.ts src/tests/observation_step19.test.ts src/tests/tracking_resolver.test.ts src/tests/tracking_precision.test.ts src/tests/star_visuals.test.ts src/tests/star_trails.test.ts src/tests/navigation.test.ts --bundle --platform=node --format=esm --outdir=.test-dist
node .test-dist/camera_tracking.test.js
npx esbuild src/tests/camera_photometry.gpu.ts --bundle --format=iife --outfile=.test-dist/camera_photometry.gpu.js
node src/tests/camera_photometry.browser.mjs chrome ../docs/evidencies/pas5.1/seguiment-continu/psf-chrome.json
node src/tests/camera_photometry.browser.mjs firefox ../docs/evidencies/pas5.1/seguiment-continu/psf-firefox.json
cd ..
node frontend/src/tests/camera_continuity.browser.mjs URL chrome despres docs/evidencies/pas5.1/seguiment-continu
node frontend/src/tests/camera_continuity.browser.mjs URL firefox despres docs/evidencies/pas5.1/seguiment-continu
node frontend/src/tests/camera_reference.browser.mjs URL chrome instrumental docs/evidencies/pas5.1/seguiment-continu
node frontend/src/tests/star_catalog_instrumental.browser.mjs URL docs/evidencies/pas5.1/seguiment-continu
```

Executar les comandes de navegador **una darrere l'altra**. Una passada va solapar la suite Firefox amb la que canviava el catàleg global: [passada no vàlida](prova-solapada-firefox.json) i [selector solapat](selector-instrumental-solapat.json). No s'utilitzen per certificar continuïtat ni comparar recomptes. També es va corregir la fixture de tracking perquè actualitzés `matrixWorld` abans de projectar, i una primera mostra d'halo quedava sota la quantització de 8 bits al radi comprovat; s'ha provat una font més intensa sense canviar la força del model. No s'han ocultat aquestes fallades ni usat com a evidència positiva.

**Col·lisió entre connexions detectada durant l'auditoria:** una altra pestanya activa al servidor habitual compartia el con profund global. La [passada sense font al patch](firefox-sense-font-al-patch.json) tenia dades d'un altre camp. Firefox en una instància oficial del mateix checkout, port 43353, amb preferències privades `.runtime-seguiment` i la mateixa biblioteca `I:/TerraLab`, sí que passa: centroide GPU 0,0028 px, zero frames buits. Això separa el defecte de concurrència del motor gràfic. Aquest checkpoint encara requereix aïllar consultes i recursos profunds per connexió; el catàleg i els controls científics poden continuar compartits.

## Prova manual

Recarregar la pestanya per carregar el bundle nou. A **Ubicació → Càmera**, activar **Seguiment** sense seleccionar cap objecte i fer avançar el temps: el camp estel·lar ha de quedar fix mentre canvien azimut/altitud/roll. Fer zoom i canviar la focal: no hi ha d'haver un buidatge del camp solapat. Desactivar seguiment fixa l'orientació i permet veure passar el cel. Les fonts molt sobreexposades poden créixer i mostrar halo, però les febles conserven el perfil puntual.
