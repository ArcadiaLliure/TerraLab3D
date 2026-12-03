# Plèiades — perfil estel·lar i contorns NGC

Correcció sobre `e256a73`, branca `apilat-fotografic`, en resposta a les captures del propietari. [Pas 19.1 vigent](../../../tasques/pendent/pas19.1-apilat-fotografic.md). Les captures «abans» són la línia base; «després» és la correcció vigent. No es declara tancat el calibratge fotogràfic absolut.

## Causes verificades

Les estrelles no faltaven del catàleg. Consulta local SIMBAD i recepció binària real del general: deu membres amb V entre 2,87 i 5,76, incloent η Tau/Alcyone (V=2,87), 27 Tau (3,63), 17 Tau (3,70), 20 Tau (3,87) i 23 Tau (4,18). El buffer conserva aquestes magnituds dins de la precisió float32. Els JSON del navegador identifiquen els índexs, magnituds i projeccions. No s'han canviat dades ni descarregat nous catàlegs.

1. El halo anterior redistribuïa una fracció del flux **ja retallat**. Una font molt intensa perdia bona part de les seves ales en saturar el nucli; quedava amb un perfil massa semblant al de fonts menys intenses.
2. Els marcadors NGC formaven part de la imatge HDR del detector. El revelat n'amplificava els marges. A més, el gruix era una fracció de la dimensió de cada objecte: les el·lipses grans esdevenien tubs.
3. La cromaticitat RGB es normalitzava al canal màxim. El shader fotogràfic no en restaurava la luminància: el color lineal d'Alcyone `[0,527115; 0,672443; 1]` tenia Y≈0,665, una pèrdua del 33,5% respecte a la luminància unitària assignada al flux V. La correcció normalitza Y abans de la PSF i del retall; no canvia V ni el punt zero. La conversió a RGB continua sent de referència, sense perfil espectral calibrat de càmera.

## Correcció

El model Python envia quatre paràmetres del perfil visual de referència: 99% del flux al nucli σ, 0,75% a 3σ i 0,25% a 24σ. La suma continua sent 100%; no s'incrementen fotons, ISO ni exposició. És una superposició gaussiana assumida, sense afirmar que calibra una òptica comercial. [Trujillo et al. (2001), §2](https://adsabs.harvard.edu/pdf/2001MNRAS.321..269T) contextualitza aquesta família de PSF; els pesos i amplades són eleccions explícites del model de TerraLab3D, no una mesura publicada. Atribució al README principal.

La representació avalua el perfil complet abans del retall del pou. En submostrejar-lo reconstrueix el disc captat i les cues pels seus moments, preservant-ne la integral. Les traces reutilitzen les mateixes ales abans del seu retall; la paritat quantitativa de traces saturades continua pendent. L'SNR conserva l'aproximació del nucli, no un ajust electrònic/òptic mesurat. El suport raster de les ales s'estén segons la intensitat i el límit real de mida de punt GPU.

NGC utilitza una capa retinguda d'anotació posterior al detector, també en telescopi fotogràfic. Traç nominal d'1,2 píxels CSS amb antialiasing, sense halo emissiu ni blending additiu. Es preserven dimensions angulars, transformació, horitzó, etiquetes i picking. La passada restaura màscara de càmera, fons i autoClear.

## Proves executades

- Backend: `pytest backend/tests/test_stacked_camera.py backend/tests/test_reference_camera.py backend/tests/test_observation_step19.py -q --tb=short` — **35 superades**.
- `python -X utf8 tools/reference_optical_psf.py` genera la [quadratura NumPy independent](referencia-psf.json) del perfil normalitzat i retallat; no utilitza dades de catàleg.
- Banc PSF: `stacking_gpu.browser.mjs chrome|firefox .../gpu-<motor>.json` — **288 casos per motor**, DPR 1/2, colors blanc/blau/vermell, diversos pics, saturacions i submostreigs. Es llegeix Y del framebuffer, comparada amb quadratura independent de cada canal. Error màxim **1,406%**, inferior al 5%. [Chromium](gpu-chrome.json), [Firefox](gpu-firefox.json). El banc ara té 512×512 per contenir les ales; les proves de soroll/cost constant es mantenen a 256×256. Soroll √N, mitjana i recursos persistents continuen passant. L'àrea equivalent de soroll del perfil òptic és 1,0172 vegades la del nucli gaussià, quantificada a la referència; l'SNR del model conserva aquesta aproximació de nucli.
- Banc NGC: `ngc_overlay.browser.mjs chrome|firefox .../ngc-<motor>.json` — **8 casos per motor**, en càmera i telescopi fotogràfic. Sobre el mateix fons negre d'aïllament, **zero píxels diferents** en activar el revelat. Dos diàmetres angulars i DPR 1/2; gruix mesurat d'1,5–2 píxels CSS incloent antialiasing. [Chromium](ngc-chrome.json), [Firefox](ngc-firefox.json).
- [Regressió GPU V2](regressio-v2.json): energia no saturada de punts/traces, picking i composició històrica conservats.
- Vertical real: `pleiades.browser.mjs URL abans|despres SORTIDA chrome|firefox`, entrypoint oficial amb estat privat i biblioteca local existent. 02/12/2026 19:35:20 UTC pausat, observador 41,212403° / 0,807272°, centre Alcyone, FOV 7,56°, APS-C 250 mm/f4/ISO800, 20×120 s, seguiment i Bortle 4. General 62.943 i con profund 21.007 fonts, sense truncament. Deu membres brillants verificats. [Abans](abans-chrome.json), [després Chromium](despres-chrome.json), [després Firefox](despres-firefox.json). Zoom visual a 1,22° sense canviar l'òptica. Cap error de pàgina/shader.
- `npm run build` passa. `npm run typecheck` continua amb els 11 errors previs d'atmosphere_renderer/GroundLights; cap error nou del canvi. Les incidències documentals prèvies de 7.1/7.2 es conserven separades.
- Regressions frontend dirigides: `star_visuals.test.ts` **29 comprovacions** i `horizon_step15.test.ts` **35**, superades; inclouen visibilitat i picking sobre l'horitzó.

La primera passada ampliada de Firefox no va poder llegir els vectors RGB retornats pel protocol BiDi del banc, tot i tenir-los a la pàgina. S'ha corregit la serialització explícita JSON del resultat i s'han verificat els 288 casos amb els vectors complets; aquella passada incompleta no és una evidència positiva.

## Comparació visual

![Abans, estrelles](abans-chrome-estrelles.png)

![Després, estrelles amb ales òptiques](despres-chrome-estrelles.png)

![Abans, NGC amb revelat](abans-chrome-ngc-revelat.png)

![Després, contorns NGC sense amplificació](despres-chrome-ngc-revelat.png)

![Zoom a Firefox](despres-firefox-zoom.png)

La referència WorldWide Telescope aportada mostra imatgeria DSS. Aquest canvi millora perfils i anotacions de les fonts de catàleg; no incorpora aquella fotografia ni nebulositat resolta a partir d'una textura difusa d'1,4°. No es presenta com una reproducció pixel a pixel del DSS ni com el calibratge d'una presa Canon.
