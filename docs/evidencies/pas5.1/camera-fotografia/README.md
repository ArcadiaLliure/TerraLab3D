# Càmera: exposició única, PSF i refresc

> Evidència històrica de `d31da60` / `739ffef`. La [revisió de seguiment, PSF i continuïtat](../seguiment-continu/README.md) substitueix la presentació directa de càmera per composició HDR lineal i una corba fixa de visualització, i amplia l'homologació al camp estret. Els valors i les captures d'aquesta primera fita es conserven amb el seu significat original.

Fita correctiva del [Pas 5.1](../../../tasques/completat/pas5.1-cataleg-estellar-simbad.md), 2 de desembre de 2026. Base Git `68f9375`, directori habitual `F:/Python/TerraLab3D`, branca `integration/navegacio-simbad`. La correcció es prova amb l'entrypoint oficial i dades locals; no s'ha creat cap worktree ni avançat `main`.

Codi funcional consolidat a `d31da60`. [Arrencada del commit](arrencada-commit.json): detector V2 i avís al menú comprovats, panorama exclòs en càmera i recuperat a ull nu, 62.943 fonts generals, cap error de pàgina. El primer intent d'aquesta prova curta ometia `observationRevision` i va acabar en timeout perquè el bridge rebutjava correctament la comanda; s'ha corregit la comanda i repetit només aquesta prova. La revisió final conserva explícitament un límit de consulta vàlid igual a zero, sense confondre'l amb absència, i repeteix les 23 proves backend afectades.

## Diagnòstic verificat i mapa de transformació

| Component anterior | Causa observada | Correcció |
|---|---|---|
| Previsualització sense seguiment, `StarTrailLayerRendererImpl` | Opacitat uniforme, sense fotometria per estrella ni resposta a ISO; projecció estereogràfica diferent de la perspectiva dels punts. Con de dades visible fora del rectangle. | Flux V i PSF gaussiana integrada al llarg de la traça; projecció perspectiva compartida i retall del sensor. |
| Punts de càmera | Mida heurística del mode instrumental, independent del detector i de l'exposició. | Senyal segons Pogson, PSF del detector projectada i guany digital. No s'incrementa el brillantor global ni el tone mapping. |
| Màscara d'enquadrament | RGB daurat també als fragments de la màscara exterior. | Negre a l'exterior; daurat només al contorn i la nansa. |
| NASA `milkyway_2020_8k.exr` | S'interpretava com un fons sense estrelles. NASA només n'exclou Hipparcos/Tycho brillants: conserva fonts febles. Les agrupacions es converteixen en taques en ampliar-les i se sumen al catàleg profund. | Panorama i capa il·lustrativa Planck exclosos de càmera; es conserven textura i preferències. Fons nocturn mitjà del detector de referència. Cap retoc o substitució del fitxer local. |
| `ObservationModeController` / `CelestialTransformState` | El con podia calcular-se amb l'SLERP visual encara en transició. La clau no invalidava el mateix azimut/altitud després d'un salt temporal. Diferència reproduïda: primer con amb 20.030 fonts profundes en lloc de les 11.034 corresponents al camp final. | Inversa del marc autoritatiu separada del marc visual. Reconsulta quan el centre equatorial es desplaça més del marge cobert, sense exigir moure el cursor. |
| `OpticsPanelImpl` | El callback llegia el DOM després del debounce; un snapshot intermedi podia substituir seguiment/perfil abans d'enviar l'edició. | Captura immediata d'un esborrany complet i preservació fins a l'acceptació o l'error. |

La Via Làctia es dibuixava darrere de les estrelles (`renderOrder=-900`, sense escriptura de profunditat): no les ocultava per profunditat. El problema era la suma visual d'un mapa que ja conté estrelles, a intensitat fixa. La seva resolució equatorial és d'uns 158″/texel; no aporta detall fotogràfic real en un camp de pocs graus. No s'han esborrat suposades nebuloses reals ni s'ha utilitzat la fotografia del propietari com a textura.

## Oracle i decisions científiques

V1 es conserva amb els seus vectors dorats com a referència històrica del [Pas 19](../../../tasques/completat/pas19-modes-optics.md). La petició explícita de corregir la causa física justifica substituir-lo a la càmera per `terralab.reference-camera.v2`; no es busca reproduir la saturació de l'oracle anterior.

Fonts primàries consultades:

- [NASA/Goddard SVS, Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851/): procedència, projecció, EXR lineal i contingut del producte Milky Way.
- [ESO/NOAO, Integration Time Calculator](https://www.eso.org/~amicol/VO/spectral/noao/ITChelpAstroSource.html): punt zero V de 9,71·10⁷ fotons/s/nm/m². L'obertura directa va fallar en aquesta sessió; la cerca sobre la pàgina oficial en va recuperar explícitament la taula V.
- [ESO, Optical Instrument Exposure Time Calculator](https://www.eso.org/observing/etc/doc/helpfors.html): relació entre senyal, fons, nombre de píxels de PSF, soroll de lectura i SNR. No s'atribueix a ESO la calibració del nostre detector hipotètic.

El model calcula `S0 = F0·88 nm·àrea(m²)·temps·Tòptica·Tatmosfera·QE`, amb `Tatmosfera=10^(−0,4·pèrdua zenital)`. L'extinció diferencial del shader és només `k·(massa d'aire−1)`: no torna a aplicar la pèrdua zenital. Cada estrella aporta `S0·10^(−0,4·V)`; Gaia utilitza V estimada amb la procedència ja preservada pel catàleg. G continua identificada com a banda de descàrrega i de cobertura Gaia.

Hipòtesis **de referència**, no especificacions de la càmera de l'usuari:

- Banda rectangular de 88 nm, QE 50%, transmissió òptica 80% si no s'indica, soroll de lectura 4 e⁻, pou de 50.000 e⁻ i corrent fosc 0,02 e⁻/píxel/s.
- Pitch indicat o derivat de la resolució; a falta de dades, 4 µm. PSF gaussiana amb FWHM mínima de dos píxels de detector i terme angular de referència de 3″, combinats en quadratura. Suport d'antialiàsing de pantalla σ=0,45 píxels CSS, sense multiplicar el flux integrat.
- Fons natural de referència de 21,8 mag/arcsec², amb la penalització del límit visual vigent. És una aproximació de fons mitjà, **no** el calibratge SQM/VIIRS pendent de 7.1-D. Sense atmosfera es retira el terme de cel i es conserva el corrent fosc. El fons fotogràfic uniforme només substitueix el cel visual en nit astronòmica; el cel diürn/crepuscular anterior es conserva.
- SNR amb soroll de font, cel i lectura; límit estimat a SNR=5. Sense seguiment, el nombre efectiu de píxels incorpora la longitud de traça. El límit del panell és conservador per a l'equador; render i picking calculen la traça segons la declinació real. La consulta cobreix el límit amb seguiment per no eliminar fonts pròximes al pol.
- ISO només multiplica el guany digital, `ISO/100`; no canvia fotons ni el límit SNR. No hi ha apilat, estirament d'histograma, soroll aleatori, nebuloses simulades ni calibració d'un detector comercial. La foto apilada aportada pel propietari és una referència estètica, no l'oracle d'una presa de 50 s a ISO 200.

La PSF i la convolució de traça conserven energia; la saturació de pantalla és explícita i el resultat es codifica una vegada a sRGB. La prova GPU aïllada fixa una tolerància del 6% per energia, incloses quantització i cues truncades; els errors observats són inferiors a l'1%. La prova no acredita radiometria completa ni equivalència RAW, resposta espectral RGB, bloom o saturació física de cada sensel abans de reduir la imatge. Els límits de fotometria de sistemes múltiples i fonts variables del Pas 5.1 continuen oberts.

## Escenari real i resultats

1280×850 CSS, DPR efectiu 1, observador 41,212403° / 0,807272°, nit `2026-07-09T22:35:00Z`, Bortle 1, atmosfera i contaminació activades, Combinat, APS-C, 250 mm, f/4; azimut 16,6°, altitud 13,8°, FOV horitzontal 7°. Es manté la mateixa pose, instant i configuració als dos navegadors, executats seqüencialment perquè la configuració científica del servidor és compartida.

La mesura separa el camp estel·lar amb una lectura del framebuffer amb/sense punts i traces. **Píxels amb senyal no és nombre d'estrelles.** Saturats són píxels amb diferència >240/255 respecte al fons. Les lectures originals completes són [abans validat](abans-validat-chrome.json), [Chromium corregit](final-chrome.json) i [Firefox corregit](final-firefox.json).

| Presa | Abans: píxels amb senyal / saturats | Ara, tots dos navegadors: píxels / saturats | Suma de senyal actual, 8 bits |
|---|---:|---:|---:|
| 2 s, ISO 800, seguiment | 305.649 / 18.507 | 2.454 / 0 | 7.507 |
| 50 s, ISO 200, seguiment | 368.361 / 39.412 | 16.414 / 3 | 50.453 |
| 50 s, ISO 1600, seguiment | 368.361 / 39.412 | 62.693 / 29 | 344.358 |
| 2 s, ISO 800, fixa | 32.542 / 0 | 2.466 / 0 | 7.502 |

Abans, les imatges a 50 s ISO 200 i 1600 donaven exactament la mateixa lectura. Ara ISO canvia el senyal de pantalla, però tots dos casos mantenen el mateix límit estimat V=16,5802 i les mateixes 41.614 fonts profundes residents. A 2 s hi ha 11.034 fonts profundes; el límit amb seguiment és V=13,2884 i el conservador sense seguiment V=12,8542. Hi ha 62.943 fonts generals Combinat. No són recomptes de deteccions dins del rectangle: el recurs cobreix el con i la representació aplica fotometria, oclusió i retall. **Zero píxels de senyal estel·lar fora del sensor** en els quatre escenaris, als dos navegadors.

La primera fila anterior conserva també l'error del con inicial; les consultes corregides afegeixen el marge de cobertura. La taula compara el resultat de la vertical completa i no aïlla només el shader amb una llista idèntica. La conservació de flux s'aïlla a la fixture GPU.

![Abans: opacitat i resposta instrumental anteriors](abans-validat-chrome-50s-iso200-seguiment.png)

![Ara: exposició única de referència, 50 s ISO 200](final-chrome-50s-iso200-seguiment.png)

![Ara: mateix camp i temps, ISO 1600](final-firefox-50s-iso1600-seguiment.png)

La nova lectura física és una imatge sense processar: no ha de tenir la brillantor d'una fotografia apilada i estirada. No s'ha suprimit cap font de la biblioteca per fer la imatge més fosca.

## Refresc, picking i navegadors

- El test real canvia paràmetres sense `mouse.move`, sense canviar pose i sense fer clic al canvas. ISO produeix una resposta observable.
- Edició real d'ISO i seguiment al formulari, seguida de la reinjecció del snapshot intermedi anterior durant el debounce: s'envia ISO 400 amb seguiment activat i el backend ho accepta. El test no confon aquesta reinjecció de prova amb un nou estat científic del servidor.
- Salt a `2026-07-10T02:35:00Z`, amb la mateixa pose: el centre de consulta canvia de RA≈54,8271° a RA≈114,9913°, sense moviment del cursor. El con afegeix un marge cobert `max(0,02°, 2,5% del radi)` a banda i banda; no es reconsulta per cada tick.
- GPU aïllada amb fonts de fixture, sense incorporar-les al catàleg: magnituds 10/11, punts/traces i DPR 1/2. Energia esperada 3 / 1,1943; observada 2,9832–2,9987 / 1,1839–1,1971. Firefox i Chromium retornen els mateixos valors. Picking accepta la font admissible, rebutja fora del sensor i rebutja la font sota SNR: [Chrome](psf-chrome.json), [Firefox](psf-firefox.json).
- Chrome 158.0.8127.37 selecciona ANGLE/NVIDIA **RTX 3060**; Firefox 161.0 selecciona ANGLE/NVIDIA **GTX 980**. La resposta estel·lar mesurada coincideix; no es pot atribuir una diferència de rendiment només al motor, perquè les GPU són diferents. No s'ha homologat la finestra incrustada concreta de VSCode ni un altre perfil de color del monitor.

## Rendiment i recursos

Mostra de 60 intervals `requestAnimationFrame` per presa, amb l'aplicació real: Chromium p50≈5,6 ms i p95≤5,7 ms; Firefox p50≈11,1 ms i p95≈11,12 ms. Són cadències observades, no temps GPU purs ni una comparació de rendiment entre motors amb la mateixa GPU. No s'havia capturat aquest benchmark abans de la correcció, i no s'afirma una acceleració respecte de V1.

Latència de configuració fins a recurs profund llest i lectura, mateixa escena: abans validat 1.067–1.122 ms en calent; ara Chromium 1.060–1.264 ms. Firefox 1.299–1.472 ms en calent, amb primera càrrega de 8.873 ms. Inclou debounce, consulta local i presentació; la primera càrrega no s'ha d'interpretar com una actualització en calent. Geometries residents estables en els quatre escenaris de cada execució (192); textures 27 en Chromium i 18 en Firefox segons la càrrega dels recursos de la sessió. `calls` al JSON és només l'última passada d'overlay, no el total de draw calls de l'escena.

Les traces afegeixen un float de magnitud per instància: 28 bytes/font en lloc de 24. L'estimador GPU es corregeix i la geometria de cinta es conserva instanciada. El test de 6.793 fonts i 96 segments comprova 193.684 bytes; ownership, substitució i `dispose` continuen verificats. No es creen textures o geometries per frame.

El manifest Gaia local conserva SHA-256 `f780322cade0661cf4a40c3fdf1c5c774cc46f04769226444639d4b176cbf05f`. No hi ha nova adquisició SIMBAD/Gaia ni canvis als catàlegs: 40.811 registres SIMBAD, 40.416 fonts residents SIMBAD i biblioteca Gaia declarada de 43.701.261 registres fins a G=15. La manca de dades més febles que la cobertura local continua sent una limitació, independent del límit estimat del detector.

## Comandes i estat de verificació

```text
python -X utf8 -m pytest backend/tests/test_reference_camera.py backend/tests/test_observation_step19.py -q
cd frontend
npm run build
npx esbuild src/tests/star_trails.test.ts src/tests/observation_step19.test.ts src/tests/star_visuals.test.ts src/tests/galactic_step10.test.ts src/tests/tracking_precision.test.ts --bundle --platform=node --format=esm --outdir=.test-dist
node .test-dist/star_trails.test.js
node .test-dist/observation_step19.test.js
node .test-dist/star_visuals.test.js
node .test-dist/galactic_step10.test.js
node .test-dist/tracking_precision.test.js
npx esbuild src/tests/camera_photometry.gpu.ts --bundle --format=iife --outfile=.test-dist/camera_photometry.gpu.js
node src/tests/camera_photometry.browser.mjs chrome ../docs/evidencies/pas5.1/camera-fotografia/psf-chrome.json
node src/tests/camera_photometry.browser.mjs firefox ../docs/evidencies/pas5.1/camera-fotografia/psf-firefox.json
cd ..
node frontend/src/tests/camera_reference.browser.mjs URL chrome final docs/evidencies/pas5.1/camera-fotografia
node frontend/src/tests/camera_reference.browser.mjs URL firefox final docs/evidencies/pas5.1/camera-fotografia
python -X utf8 tools/validate_skeleton.py
python -X utf8 tools/validate_docs.py
python -X utf8 tools/check_doc_links.py
git diff --check
```

Resultats: backend **23 superades**, traces **69**, visuals **26**, galàctic **36**, observació i precisió **superades**, GPU i vertical reals dels dos navegadors **superades**, esbuild i esquelet **superats**. L'esquema JSON es valida amb un snapshot real V2; es corregeixen també les omissions prèvies de `queryMagnitudeLimit` i del valor resident 0 al contracte.

Incidències de la iteració, sense ometre proves fallides: primera arrencada/refús de connexió i un timeout inicial de bootstrap; primera prova llegia un `ready` antic durant el debounce (mostra [no vàlida per comparar](abans-chrome.json), substituïda per `abans-validat`). La primera prova de contracte usava una signatura inexistent; després va detectar les omissions reals de l'esquema. La fixture de controlador no inicialitzava el nou vector de centre i es va corregir; dues incompatibilitats de tipus `Scene/Group` a la fixture GPU s'han corregit. El [registre intermedi](despres-chrome.json) és anterior a la retirada del panorama i a la correcció del con inicial; no es presenta com a resultat final. Els intents d'execució inline de Node van fallar per resolució de mòdul/cometes i es van substituir per scripts reproduïbles.

`npm run typecheck` continua pendent de les **11 incidències prèvies** a `atmosphere_renderer.test.ts` i `GroundLightsLayerRenderer.ts`; no es declara passada global. La validació documental conserva les **13 incidències / 6 enllaços previs de 7.1/7.2**, que no s'amplien a aquesta fita. No es repeteixen les bateries SIMBAD/Gaia ni la matriu Bortle ja superada quan no en canvia el comportament científic. El Pas 5.1 continua a `pendent/`; l'homologació instrumental general, sistemes múltiples i condicions de redistribució es mantenen obertes. Les atribucions noves són al README principal i la llicència del codi no canvia.

## Prova manual

Des de `F:/Python/TerraLab3D`, executar `python tools/run_terralab3d.py` i obrir l'URL indicada (normalment `http://127.0.0.1:14398`). Recarregar la pestanya per carregar el bundle nou. Fixar una hora nocturna, Bortle 1 i Combinat; a Ubicació seleccionar Càmera, APS-C, 250 mm, f/4, 50 s, ISO 200 i seguiment. Comparar ISO 1600 i seguiment desactivat sense moure la càmera. Canviar després l'hora: el camp profund s'ha de renovar sol. Tornar a ull nu recupera les preferències de Via Làctia i Planck.

El menú Cel explica explícitament l'exclusió del fons en càmera al costat de les opcions de Via Làctia/Planck; els controls conserven la preferència que es recupera en tornar a ull nu.
