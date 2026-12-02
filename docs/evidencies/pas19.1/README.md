# Pas 19.1 — registre d'implementació i homologació

Base `3eb3d93`, branca `apilat-fotografic`, directori habitual. [Especificació i criteris oberts](../../tasques/pendent/pas19.1-apilat-fotografic.md).

## Fita 1 — sèrie executable i interacció

V3 reutilitza el detector explícit V2 i calcula la mitjana de N preses equivalents: electrons mitjans i saturació per subpresa invariants respecte a N; desviació del fons dividida per √N; límit SNR calculat per la sèrie. ISO modifica guany i nivell de saturació del conversor de referència. No es declara una electrònica Canon calibrada. El temps total és només una magnitud derivada; no substitueix els segons de cada presa. Telescopi fotogràfic deriva f=focal/diàmetre i utilitza el mateix model, amb configuració independent de la càmera.

Contracte d'observació 2 i protocol bridge 4. Preferències v1 acceptades amb N=1/revelat off; v2 conserva captures i telescopi. Els perfils antics es preserven. No s'han adquirit ni modificat catàlegs locals.

La presentació V3 inclou soroll estable aproximat i revelat opcional; encara cal homologar GPU, saturació abans del reescalat, perfils fotogràfics i rendiment. No es dona aquesta part per completada amb les proves de formulari.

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

## Pendent

Homologació científica/GPU de V3, comparació fotogràfica, fons ESO, zoom/dues vistes, memòria i benchmarks. No es certifica el Pas 19.1 ni el Pas 5.1.
