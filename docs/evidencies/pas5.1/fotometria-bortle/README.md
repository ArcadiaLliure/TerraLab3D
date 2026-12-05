# Diagnòstic i correcció de la fotometria a ull nu

Treball de l'1 de desembre de 2026, sobre `fccee68`, a `integration/navegacio-simbad`. La petició del propietari és corregir poques estrelles, massa febles i poc diferenciades, i verificar els controls i les nou classes Bortle. S'emmarca al render pendent del [Pas 5.1](../../../tasques/completat/pas5.1-cataleg-estellar-simbad.md), sense reobrir la calibració VIIRS/XOCL.

## Caracterització prèvia i decisions

La biblioteca Gaia general conté 62.723 fonts reals; no es descarreguen dades per aquesta correcció. La funció de Bortle existent continua essent `7,6 − 0,5·(classe−1)`, aproximació del projecte, sense substituir-la per una nova calibració de SQM. La contaminació desactivada equival al límit natural 7,6: a Bortle 1 és correcte que aquest control no canviï la visibilitat. Desactivar l'atmosfera retira extinció i crepuscle, i conserva l'oclusió geomètrica.

La cadena de dades s'ha comprovat també per a les fonts més brillants: el mínim real del general Gaia històric és **G=1,73160696**. El mode Combinat, reconciliat amb les dades SIMBAD existents, té 62.943 fonts generals, mínim visual **V=−1,46** i tres fonts amb V<0. Per tant, Gaia sol i Combinat no poden tenir exactament el mateix conjunt d'estrelles brillants; no s'han inventat fonts ni pujat lluminositats per compensar aquesta diferència de cobertura. S'ha mantingut la selecció explícita de catàleg.

S'han mesurat dues causes de pèrdua en pantalla:

- El mínim d'un píxel del punt, multiplicat pel perfil circular amb `discard`, dóna **zero senyal per magnituds 6 i 7** en la PSF de prova a FOV 120°. El límit científic no les havia exclòs. La fase del píxel i el DPR han de formar part de la verificació.
- Després del fade ambiental, s'aplicava `1/(1+10^(0,4·(m−4,5)))` a l'alfa, que es multiplicava després de codificar sRGB. Això barrejava detecció amb resposta de pantalla, introduïa un altre llindar al picker i reduïa excessivament les febles. El color del catàleg ja es descodificava de sRGB una vegada; el renderer usa `NoToneMapping`, exposició 1. No s'ha trobat una segona transformació de tone mapping.

L'[oracle autoritzat, stars_renderer.py:1715–1743](https://github.com/ArcadiaLliure/TerraLab/blob/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d/TerraLab/render/stars_renderer.py#L1715) usa flux de Pogson, referència de contrast igual al límit menys 1,8 mag i transferència saturant `flux/(1+flux)`. Es reutilitza aquesta referència, amb autoritat Python i uniform de presentació; no s'incorporen el boost addicional ni els ajustos segons el contingut del frame de l'oracle. La V del catàleg no es modifica. La intensitat i el perfil radial s'apliquen en RGB lineal abans de codificar sRGB, separats de la detecció. La PSF té suport mínim de dos píxels CSS, amb DPR efectiu conservat també per als recursos rebuts després de redimensionar.

## Escenaris i toleràncies fixades

`stellar_bortle.browser.mjs` usa el mateix camp Gaia, observador habitual, azimut 309,3°, altitud 35,3°, FOV 120°, viewport 1.280×850 i Chrome headless amb `--enable-unsafe-swiftshader`. Compara Bortle 1–9, atmosfera desactivada i contaminació desactivada. Mesura diferències de framebuffer amb estrelles activades/desactivades, no només uniforms. La PSF aïllada és una còpia temporal del recurs; les dades reals no es modifiquen.

- Flux relatiu abans de compressió: cinc magnituds → 100, tolerància relativa 1e−8 als tests CPU.
- Mateixes fonts i versió general durant les nou classes; senyal total estrictament decreixent en nit astronòmica.
- PSF admissible de magnitud 7,4: senyal positiu a les quatre fases de píxel; magnitud 8 amb límit 7,6: zero senyal.
- Paritat de mida CPU/GPU amb DPR real; cap recàrrega de catàleg per aplicar el contrast.
- Nit de referència: **2026-07-09 22:35 UTC**. L'assaig addicional a **20:07:08 UTC**, llegit com a possible escenari de la captura, té Sol a −6,405° i penalització de crepuscle de 4,972 mag: no es tracta com a nit fosca ni s'elimina aquesta penalització per mostrar més estrelles.

## Mapa de transformació

| Component | Acció | Responsabilitat |
|---|---|---|
| `SkyVisibilityCalculator`, `SkyEnvironmentSnapshot` | ADAPT | Referència de contrast autoritativa, separada del límit científic. |
| `StarVisibilityEvaluator` | ADAPT | Detecció ambiental i transferència CPU amb flux de Pogson. |
| `starShader`, `starVisualParams` | ADAPT | Intensitat en lineal, PSF mostrejable i mida coherent amb picking. |
| `StarFieldRenderer`, `ThreeSceneHostImpl` | ADAPT | Uniforms i DPR resident, sense reconstruir buffers. |
| Biblioteca, astrometria, reconciliació, VIIRS/XOCL, traces instrumentals | REUSE | Conservar la ciència i dades; la resposta de traces pendent no es dona per resolta aquí. |

## Estat de validació

La [passada anterior de nit](abans-bortle.json) i la [passada anterior de crepuscle](abans-crepuscle-bortle.json) conserven les mesures sense corregir. En nit, Bortle 1 tenia 2.183 píxels amb senyal i suma 64.030; Bortle 9, 152 i 9.923. La PSF de magnituds 6, 7 i 7,4 donava zero en totes quatre fases assajades.

La [passada posterior](despres-bortle.json) supera les comprovacions de les nou classes, controls i PSF. El recompte i la versió del recurs general són constants dins de cada matriu. No es canvien les dades ni el límit científic per obtenir el resultat.

| Bortle | Límit zenital V | Píxels amb senyal abans | Després | Suma de senyal després |
|---:|---:|---:|---:|---:|
| 1 | 7,6 | 2.183 | 9.198 | 665.153 |
| 2 | 7,1 | 1.546 | 5.356 | 388.196 |
| 3 | 6,6 | 1.134 | 3.176 | 229.923 |
| 4 | 6,1 | 860 | 1.888 | 137.314 |
| 5 | 5,6 | 673 | 1.122 | 80.158 |
| 6 | 5,1 | 483 | 633 | 46.345 |
| 7 | 4,6 | 355 | 387 | 29.038 |
| 8 | 4,1 | 247 | 262 | 18.271 |
| 9 | 3,6 | 152 | 162 | 10.899 |

Són píxels de framebuffer, **no recomptes d'estrelles**. El senyal és el màxim increment RGB de cada píxel, sobre 8 bits, sumat a tota la superfície. També es conserven els recomptes amb increment ≥4, ≥8 i ≥16. La millora no és un boost constant: la major recuperació es produeix en les fonts febles admeses del cel fosc.

En la PSF blanca de magnitud 7,4, el pic passa de zero a **24–39** segons la fase del píxel; la de magnitud 8 continua donant zero. Les fonts de magnitud 0, 2, 4, 6 i 7 mantenen ordre de senyal i amplada diferents. El model conserva el factor de flux físic abans de la compressió; la imatge comprimida d'una pantalla de 8 bits no conserva una relació radiomètrica absoluta 100:1 entre els pics.

### Controls i interpretació

- Bortle 1, atmosfera i contaminació actives: suma **665.160** en la mostra de controls.
- Mateix camp sense atmosfera: **888.213**; desapareixen extinció i crepuscle, amb canvi real en els píxels.
- Mateix camp sense contaminació: **665.160**, idèntic al Bortle 1 actiu perquè no hi havia penalització artificial.
- Desactivar contaminació després de Bortle 9 recupera **665.160**, enfront dels 10.899 urbans de la matriu.
- L'assaig de crepuscle conserva el seu Sol a −6,405° i la seva supressió. El límit Bortle del panell és zenital i **no** promet magnitud 7,6 visible durant el crepuscle. No s'ha extrapolat la data de la captura com a certesa de la sessió original.

![Abans, Bortle 1](abans-bortle-1.png)

![Després, mateix camp i instant, Bortle 1](despres-bortle-1.png)

![Després, Bortle 5](despres-bortle-5.png)

![Després, Bortle 9](despres-bortle-9.png)

### Picking, DPR i rendiment

La [prova específica de picking i mostreig](picking-dpr-fov.json) selecciona la font real `gaia-local:1729093742484760320`, G=5,41654 i V estimada=6,37567, a altitud 42,165°. Manté la banda i procedència, i rebutja la mateixa font en Bortle 9. La mostra de framebuffer de magnitud 8 amb límit 7,6 és nul·la, de manera que la millora no evita el filtre científic.

FOV 45°/120°, DPR sol·licitat 1/2: el DPR efectiu mesurat és 1 o **1,65748386** segons el pressupost de resolució, i coincideix exactament amb l'uniform dels recursos rebuts després del redimensionament. El suport mínim continua essent dos píxels CSS. La primera passada amb canvi només de DPR no havia provocat un `resize` CSS i conservava DPR efectiu 1; s'ha reforçat la prova canviant també l'amplada i exigint DPR efectiu >1.

90 frames, amb el camp de nit corregit: P50 **5,6 ms**, P95 **5,7 ms**. És una mostra puntual de la configuració de prova; no s'ha mesurat un P95 anterior comparable ni es declara una prova de memòria sostinguda. El canvi afegeix un escalar al contracte de visibilitat i uniforms; no afegeix geometria ni atributs per estrella. La biblioteca continua intacta: manifest Gaia SHA-256 `f780322cade0661cf4a40c3fdf1c5c774cc46f04769226444639d4b176cbf05f`.

## Comandes i resultats

Des de l'arrel, amb `PYTHONPATH=backend/src`:

```text
python -m pytest -q backend/tests/test_bortle_photometry.py backend/tests/test_ephemeris_step8.py
21 passed in 1.67s
python -m pytest -q backend/tests/test_observation_step19.py backend/tests/test_lighting_step8_7.py backend/tests/test_astronomical_events_step9.py
39 passed in 10.75s
```

A `frontend/`, compilació dels fitxers amb esbuild, seguida de `node .test-dist/<nom>.test.js`:

- `star_visuals`: **26 comprovacions superades**. Inclou el factor 100 de Pogson, separació detecció/intensitat, extinció, mida mínima CSS i DPR, i paritat de càmera/ull nu.
- `horizon_step15`: **35 comprovacions superades**, amb exclusió per relleu i alliberament de recursos.
- `observation_step19` i `tracking_precision`: **superades**; modes, ownership i projecció precisa preservats.

Amb l'entrypoint oficial `python tools/run_terralab3d.py`:

```text
node frontend/src/tests/stellar_bortle.browser.mjs URL abans DIRECTORI
node frontend/src/tests/stellar_bortle.browser.mjs URL despres DIRECTORI
node frontend/src/tests/stellar_sampling.browser.mjs URL DIRECTORI
node frontend/src/tests/star_catalog_instrumental.browser.mjs URL DIRECTORI
```

Les passades anterior/posterior de Bortle i la de picking/DPR són superades. La [regressió instrumental](selector-instrumental.json) confirma 39.660 fonts profundes en Combinat, zero en SIMBAD sol (tot el local SIMBAD ja és general), i recuperació de les 39.660 en tornar a Combinat, sense errors ni sortida accidental de càmera amb Esc. Les dades de les proves continuen sent locals; no s'inicia cap adquisició.

`npx tsc --noEmit --pretty false` conserva els **11 errors previs** d'`atmosphere_renderer.test.ts` i `GroundLightsLayerRenderer.ts`, sense errors nous en els fitxers modificats. La compilació esbuild de l'aplicació i les proves dirigides ha passat.

`python tools/validate_docs.py` i `python tools/check_doc_links.py`: executats. Conserven les **13 incidències documentals i 6 enllaços trencats previs de 7.1/7.2**, sense incidències noves d'aquest abast. `git diff --check`: superat. README, manual, inventari, índex, Pas 7 i fita del Pas 5.1 actualitzats; el document 5.1 continua a `pendent/`.

## Fonts, abast i estat documental

Fonts primàries consultades: [oracle TerraLab fixat](https://github.com/ArcadiaLliure/TerraLab/blob/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d/TerraLab/render/stars_renderer.py#L1715), [flux de Pogson, SDSS](https://www.sdss4.org/dr16/algorithms/magnitudes/), [article original de Bortle](https://www.skyandtelescope.org/wp-content/uploads/BortleDarkSkyScale.pdf) i [gestió de color de Three.js](https://threejs.org/manual/pages/color-management.html). Les atribucions noves consten també al [README principal](../../../../README.md), dins la secció existent.

Es tanca aquesta fita de pèrdua de fonts, controls i resposta a ull nu. El [Pas 5.1](../../../tasques/completat/pas5.1-cataleg-estellar-simbad.md) complet continua pendent de les seves altres comprovacions: referències fotomètriques de sistemes múltiples, resposta de traces sense seguiment, permisos de redistribució, homologació general de constel·lacions i estabilitat sostinguda. La resposta visual és una aproximació de pantalla amb contrast comprimit, no una calibració absoluta de monitor o d'agudesa visual individual. No s'ha anticipat el calibratge VIIRS/XOCL ni la visió adaptativa amb zoom.
