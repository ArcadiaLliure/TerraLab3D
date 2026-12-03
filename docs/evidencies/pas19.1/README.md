# Pas 19.1 — registre d'implementació i homologació

Base `3eb3d93`, integrat a `main` (`5c23454`). [Especificació tancada per ajust d'abast](../../tasques/completat/pas19.1-apilat-fotografic.md).

**Perfil vigent:** la [correcció posterior de les Plèiades i NGC](pleiades/README.md) conserva la luminància V en aplicar el color, substitueix el halo posterior al retall per ales òptiques prèvies, amb 288 casos GPU per motor, i separa les anotacions del revelat. Els resultats de la fita 2 descriuen la seva línia base; els recomptes de fonts i proves d'interacció continuen sent evidències de les dades i recorreguts indicats.

**Revelat vigent:** l'[ajust d'Orió](orio/README.md) retira el pedestal positiu de tres sigma i aplica l'asinh per luminància amb RGB blend. Les captures anteriors continuen documentant les seves etapes; la referència actual del fons revelat és la comparació d'Orió, amb resposta lineal idèntica. Nebulositat detallada exclosa per confirmació del propietari.

**Color vigent:** la [revisió espectral](color/README.md) substitueix la paleta BP−RP i el mostreig B−V anteriors, preservant índexs i magnituds. Les captures d'Orió prèvies conserven valor de regressió del fons i revelat; el color actual es documenta a la nova comparació.

## Fita 1 — sèrie executable i interacció

V3 reutilitza el detector explícit V2 i calcula la mitjana de N preses equivalents: electrons mitjans i saturació per subpresa invariants respecte a N; desviació del fons dividida per √N; límit SNR calculat per la sèrie. ISO modifica guany i nivell de saturació del conversor de referència. No es declara una electrònica Canon calibrada. El temps total és només una magnitud derivada; no substitueix els segons de cada presa. Telescopi fotogràfic deriva f=focal/diàmetre i utilitza el mateix model, amb configuració independent de la càmera.

Contracte d'observació 2 i protocol bridge 4. Preferències v1 acceptades amb N=1/revelat off; v2 conserva captures i telescopi. Els perfils antics es preserven. No s'han adquirit ni modificat catàlegs locals.

La presentació V3 inclou soroll estable aproximat i revelat opcional. La fita 2 concreta les proves GPU assolides i les limitacions que continuen obertes; les proves de formulari no substitueixen l'homologació científica.

```text
python -X utf8 -m pytest backend/tests/test_stacked_camera.py backend/tests/test_reference_camera.py backend/tests/test_observation_step19.py -q --tb=short
# 35 passed
cd frontend
npx esbuild src/tests/camera_tracking.test.ts src/tests/observation_step19.test.ts --bundle --platform=node --format=esm --outdir=.test-dist
node .test-dist/camera_tracking.test.js
node .test-dist/observation_step19.test.js
npm run build
# superats; typecheck manté els 11 errors previs d'atmosphere_renderer/GroundLights
cd ..
node frontend/src/tests/stacking.browser.mjs http://127.0.0.1:63590 chrome docs/evidencies/pas19.1
```

[Chromium, prova real](chrome-apilat.json): 16×20 s=320 s, soroll calculat ×0,25, fons invariant; clic simple estable, doble clic centra, telescopi 9×10 s i retorn a ocular visual; cap error de pàgina. Executada sobre entrypoint oficial amb estat privat `.runtime-apilat`, mateixa biblioteca `I:/TerraLab`. La data 26/07/2024 23:30 UTC d'aquesta prova és una fixture, no l'hora verificada de la foto de Lladurs; tampoc homologa encara aquell observador.

[Firefox](firefox-apilat.json) supera el mateix recorregut, sense errors de pàgina. Les dues passades són seqüencials perquè canvien la configuració científica compartida.

![Controls de sèrie i càmera](chrome-camera-apilada.png)

![Telescopi al focus fotogràfic](chrome-telescopi-fotografic.png)

Incidències corregides durant la fita: import de l'adaptador de persistència a la prova nova; esquema i assert històric actualitzats a V3. La primera prova de clic va detectar també un segon seguiment automàtic al subscritor general de selecció, que s'ha suprimit en fotografia. La fixture inicial de doble clic feia servir un únic pointerup amb `clickCount=2`; ara envia dos clics físics separats 80 ms. No s'han utilitzat les passades fallides com a evidència positiva.

## Fita 2 — retall, soroll i fons fotogràfic

El retall s'aplica al perfil de cada subpresa, sense ampliar el pou amb N. Per a una PSF gaussiana de pic P i marge C, la integral retallada és `2πσ²·C·(1+ln(P/C))` quan P>C. S'ha contrastat per quadratura NumPy i per lectura flotant del framebuffer. A escala submostrejada, la reconstrucció gaussiana pels moments conserva aquesta integral; és una aproximació de la forma convolucionada, no una PSF comercial mesurada. El halo individual redistribueix fins a l'1% del flux captat. Les traces tenen retall, però la seva paritat saturada encara no està homologada quantitativament.

[Chromium GPU](chrome-gpu.json) i [Firefox GPU](firefox-gpu.json): **72 casos per navegador**, DPR 1/2, diversos pics, marges de saturació, amplades i factors de reescalat. Error màxim de flux **0,773%**, inferior al 5%. El soroll del framebuffer passa de σ=0,00139530 a σ=0,000348824 per N=16: relació 0,25; el fons es conserva aproximadament a 0,1. La llavor no canvia a cada frame. El revelat empra el soroll de la subpresa per fixar l'estirament, evitant compensar artificialment la millora √N.

El banc de composició de 256×256, amb `gl.finish()`, manté **un target, 786.432 bytes, dues geometries i dues textures** per N=1,16,10.000. Chromium: mediana aproximada de 0,1 ms, P95 ≤0,3 ms. Firefox: 0–2 ms; el temporitzador no resol aquests costos amb més precisió. És una comparació de N sobre el mateix banc, **no** el benchmark global contra el commit base.

```text
python -X utf8 -m pytest backend/tests/test_diffuse_sky.py backend/tests/test_stack_physical_reference.py backend/tests/test_stacked_camera.py backend/tests/test_layer_database.py -q --tb=short
# 25 passed: quadratura, Monte Carlo de lectura per presa, triangle fotogràfic,
# integració, migració conservadora i detecció de derivat local corromput.
cd frontend
npx esbuild src/tests/stacking.gpu.ts --bundle --format=iife --outfile=.test-dist/stacking.gpu.js
node src/tests/stacking_gpu.browser.mjs chrome ../docs/evidencies/pas19.1/chrome-gpu.json
node src/tests/stacking_gpu.browser.mjs firefox ../docs/evidencies/pas19.1/firefox-gpu.json
npx esbuild src/tests/galactic_step10.test.ts src/tests/camera_tracking.test.ts src/tests/observation_step19.test.ts --bundle --platform=node --format=esm --outdir=.test-dist
node .test-dist/galactic_step10.test.js
node .test-dist/camera_tracking.test.js
node .test-dist/observation_step19.test.js
# 40 comprovacions galàctiques, incloent càrrega concurrent única del derivat,
# canvi visual/fotogràfic i casella de visibilitat; els dos recorreguts superats.
```

### Recurs i procedència

El TIFF públic [ESO/S. Brunier `eso0932a`](https://www.eso.org/public/images/eso0932a/) de 6000×3000 ocupa 29.082.084 bytes. Font SHA-256 `10f209ab83e1fd89e7fa1ed70277ffc6ed19c43549f04ec637c6806d98aff035`. S'ha adquirit **una vegada** amb el gestor existent. Les iteracions posteriors reutilitzen el fitxer local; cap nova descàrrega SIMBAD/Gaia. No s'inclou la base local de dades al commit.

El processador `eso0932a-diffuse-v3` aplica ICC→sRGB, obertura de 21 píxels, suavitzat σ=10 i reducció 3000×1500; conserva l'original i un manifest amb hashes. Derivat SHA-256 `89927e9ddf6c0982098d6858813ca20884621fa382fca4910d23e423cf17ec52`. La descoberta en una altra configuració local verifica font i derivat abans de declarar-lo READY. El catàleg antic incorpora el descriptor i conserva variants personalitzades. Càrregues simultànies del mateix recurs/version es comparteixen; no hi ha duplicació d'uploads.

**Calibratge relatiu declarat:** normalització al percentil 99,5, referència assumida V=20 mag/arcsec², estructura mínima aproximada 1,4°. No hi ha radiància ESO absoluta ni detall DSS a petits camps. La prova de neteja retira un pic compacte i conserva un núvol ampli dins del 5%; no certifica l'absència de tot residu estel·lar de la fotografia original. Els primers derivats amb textura residual es van rebutjar i no són les captures vigents.

Llicència [CC BY 4.0 segons ESO](https://www.eso.org/public/outreach/copyright/), amb modificació declarada. Atribució afegida a la secció existent del **README principal** i visible al HUD. No es modifica la llicència del codi ni s'utilitza l'original restringit de 800 milions de píxels. NASA i Planck queden exclosos de fotografia; continuen disponibles en visual. El derivat difús afegeix aproximadament 24 MB de textura GPU (amb mipmaps), independent de N.

### Camp real i densitat

[Captura, snapshot i recompte](via-lactia.json), entrypoint oficial al port de prova 43234. Fixture: 26/07/2024 22:30 UTC, observador predeterminat 41,212403° / 0,807272°, centre RA=271°, Dec=−20°, Bortle 1, Canon 90D 14 mm/f2,8/ISO3200/20s, sense seguiment. **No és l'observador de Lladurs ni l'hora resolta de la foto.** Camp del preset 77,07°×55,72°.

| Cadena | 1×20 s | 16×20 s, revelat |
|---|---:|---:|
| Fonts residents, general + con profund | 195.944 | 312.943 |
| Dins del sensor | 74.452 | 135.534 |
| Sobre l'horitzó | 71.754 | 130.781 |
| SNR ≥5 | 19.264 | 88.348 |
| Elegibles segons filtres de render | 27.899 | 101.553 |

La segona consulta arriba al límit vigent de 250.000 fonts profundes i consta **truncada**. Els comptatges elegibles usen la projecció i l'SNR compartits; no són deteccions sobre píxels ni certifiquen contrast perceptible. La primera consulta registrada va trigar 55,4 s; una espera inicial de prova de 60 s va esgotar-se en la següent consulta. S'ha corregit la fixture perquè esperi el READY de la revisió nova, sense interpretar «carregant» com a cel complet. El recurs resident anterior es conserva durant la renovació.

![Presa única, sense revelat](via-lactia-natural.png)

![Setze preses i revelat opcional](via-lactia-apilada-revelada.png)

### Seguiment i zoom

Recorregut real de 10.000 mm, f/1,8, ISO800 i 500 s; temps accelerat, zoom i renovació instrumental. [Chromium](apilat-chrome.json): 705 frames amb seguiment, zero absències, deriva del centroide GPU 0,00121 px. [Firefox](apilat-firefox.json): 494 frames, zero absències, deriva 0,00077 px. Cinc canvis de zoom sense reconsulta ni buidatge. Muntura fixa durant 12 s: zero buidatges i renovacions efectives, sense moure azimut/altura/rotació. Cap error de pàgina o shader. El backend ha registrat avisos `WinError 10054` en tancaments de sockets de proves; no s'interpreten com a «cap error de backend».

```text
node src/tests/camera_continuity.browser.mjs http://127.0.0.1:43234 chrome apilat ../docs/evidencies/pas19.1
node src/tests/camera_continuity.browser.mjs http://127.0.0.1:43234 firefox apilat ../docs/evidencies/pas19.1
```

### Regressions i dues vistes

[Escenari de 250 mm](250mm-referencia.json), Canon 90D, f/4, ISO100, seguiment i el mateix camp: 1×120 s contra 6×20 s. Integració de 120 s en tots dos; fons mitjà per presa de 15,6759 contra 2,61265 e⁻/píxel, saturació invariant de 50.000 e⁻. Límits calculats 17,389 i 16,769: les sis lectures penalitzen la sèrie. Recurs profund de 153.141 fonts sense truncament; 62.499 dins del sensor, 62.499/62.497 amb SNR≥5. El target HDR es manté únic i en 12.700.080 bytes. Ordre `node src/tests/instrumental_reference.browser.mjs http://127.0.0.1:43234 ../docs/evidencies/pas19.1`, superada.

![Una presa de 120 segons](250mm-presa-120s.png)

![Sis preses de 20 segons sense revelat](250mm-sis-preses.png)

**Límit visual pendent:** SNR suficient al sensor no implica contrast perceptible després del reescalat i de quantitzar a 8 bits. Sense revelat, la resposta és lineal amb codificació sRGB; no reprodueix la corba JPEG interna de Canon. La captura encara mostra moltes fonts molt febles. No es declara resolta la correspondència gràfica amb la foto real augmentant arbitràriament el guany.

La regressió addicional `test_reference_camera.py test_observation_step19.py test_galactic_step10.py test_galactic_asset_variant.py` suma **39 proves backend superades**, a més de les 25 anteriors. [Regressió GPU V2](regressio-v2-gpu.json): energia de punts i traces no saturades, picking i composició HDR històrica conservats. `npm run build` passa; `npm run typecheck` conserva els 11 errors previs d'atmosphere_renderer/GroundLights, sense errors nous. `tools/validate_docs.py` conserva les 13 incidències prèvies de 7.1/7.2; `tools/check_doc_links.py` detecta els mateixos sis enllaços antics, cap enllaç nou trencat d'aquest pas.

[Dues vistes Chromium–Firefox](dues-vistes.json), ordre `node src/tests/camera_views.browser.mjs http://127.0.0.1:43234 ../docs/evidencies/pas19.1`: camps independents de 9 i 42 fonts profundes, canvi de camp d'una vista sense substituir l'altra, picking amb el mateix requestId, cleanup en desconnectar, reconnexió de pestanya i socket, canvi SIMBAD/Combinat i recuperació. Zero recursos aliens rebuts.

Una iteració de la fixture ampla va apuntar sota l'horitzó perquè fixava l'objectiu abans d'acabar la interpolació del salt temporal. S'ha corregit esperant l'hora autoritativa i la transició visual; la prova vigent exigeix també fonts sobre l'horitzó amb SNR suficient. Aquella passada de zero fonts no s'utilitza com a evidència positiva.

## Pendent

Les verificacions d'homologació absoluta traslladades al [Pas 38](../../tasques/pendent/pas38-homologacio-final.md) i l'estat del [Pas 19.1 completat per ajust d'abast](../../tasques/completat/pas19.1-apilat-fotografic.md) conserven la traçabilitat completa sense certificar el Pas 5.1 ni la resposta JPEG d'una Canon 90D comercial.
