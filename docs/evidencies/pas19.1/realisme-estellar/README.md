# Realisme visual estel·lar — PSF Moffat, jerarquia fotogràfica, con profund i colorimetria

Fita del [Pas 19.1](../../../tasques/pendent/pas19.1-apilat-fotografic.md), 02–03/12/2026. Branca `apilat-fotografic` sobre base `472812d`. Abast: morfologia PSF, jerarquia fotogràfica en gran/mitjà/llarg angular, aurèoles Moffat `β=1.8`, difracció òptica coherent amb l'instrument, colorimetria empírica `BP−RP → Teff`, gestió del con profund sense artefacte circular en gran angular, composició HDR lineal i comportament al zoom als tres modes (`eye`, `telescope` visual/fotogràfic i `camera`), sense afegir controls UI ni generar estrelles fictícies.

## Deficiències detectades i corregides (Iteracions 1 i 2)

1. **Morfologia i fotometria a ull nu i telescopi visual (Iteració 1):** `STAR_VERTEX_SHADER` i `STAR_FRAGMENT_SHADER` dibuixaven discs plans (`smoothstep(0.15, 1.0, dist)`) amb diàmetre creixent amb `(7.0 - vMagnitude) * 1.8`, i només aplicaven la transferència de flux a `u_nakedEyeResponse`.
2. **Inflament al zoom i pèrdua cromàtica (Iteració 1):** `computeStarFovScale` pujava fins a `2.5×`, la normalització per luminància unitària només s'aplicava a `u_photoV3`, i 165 extrems `B−V` de SIMBAD queien fora de `[-0.4, 2.0]` emblanquint-se. A més, el telescopi visual no tenia `queryMagnitudeLimit`.
3. **Artefacte circular («redondel central») en ampliar la focal (Iteració 2):** un canvi de focal llarga a gran angular conservava el recurs `stars:deep:camera` anterior mentre `request_deep_catalog` trigava >20–30 s per un bucle Python de deduplicació i filtratge sobre 3,4 M d'estrelles + recalcular `gaia_ids` 99 vegades per consulta, deixant un cercle dens al centre durant tot el trànsit. Corregit mitjançant disposició immediata de `stars:deep:camera` quan `effectiveRadius > loadedDeepRadiusDeg * 1.35`, tolerància `1e-3` a `update_environment` contra cancel·lacions per deriva infinitesimal, i processament vectoritzat per blocs NumPy a `request_deep_catalog` (`r=25°` reduït a **2,23 s**).
4. **Manca de jerarquia fotogràfica i aspecte de soroll digital a `123 mm, f/1.8, ISO 3200, 29×30 s` (Iteració 2):**
   - `develop()` aplicava `asinh` directament en espai lineal abans que `#include <colorspace_fragment>` apliqués gamma sRGB `^(1/2.4)` una segona vegada, elevant estrelles febles (`V=13,5–15`) a `84–141/255` i ofegant l'escena com soroll homogeni. A més, `u_singleNoise` es dividia per `pixelsPerCss`, inflant l'estirament en zoom. Corregit aplicant `srgbToLinear` sobre la sortida display-referred d'`asinh` (`stretch = clamp(0.18 / sensorSingleNoise, 1, 10000)`) i deixant una única codificació sRGB final.
   - En focals mitjanes/amples (`q² = 0,106` a `123 mm`), el terme `resampled` substituïa la cua Moffat per una gaussiana, el perfil exterior era massa curt (`7σ`), i `photoPointPixel` limitava la suma PSF+espícules a `u_photoSaturationCss` en comptes del sostre real de sensor `capSens = u_photoSaturationCss / q²`, aixafant les estrelles brillants un ~90%. Corregit preservant la llei de potències **Moffat β=1.8** (`0,015 @ 3,0σ`, `0,0080 @ 14,0σ`) dins `resampled` i aplicant `capSens` real.
5. **Colorimetria esbiaixada cap al taronja i pèrdua del blau als halos (Iteració 2):** l'ajust pur de cos negre Planck sobre-refredava les estrelles K/M (`BP−RP = 1,4..3,0`) entre 200 i 800 K pel filtre `RP` fins a 1050 nm, mentre la doble gamma ressaltava totes aquestes estrelles febles a l'image. Substituït pel calibratge empíric monòton `Gaia DR3 BP−RP → Teff` (PCHIP Fritsch–Carlson sobre Pecaut & Mamajek 2013/2022 i Mucciarelli+2021, `terralab.gaia-teff-srgb.v2`), preservant la cromaticitat blava abans de saturar al nucli blanc.

## Mapa de transformació vigent

| Component | Canvi realitzat | Fitxer |
| --- | --- | --- |
| Colorimetria empírica Gaia DR3 | Interpolació monòtona `BP−RP → ln(Teff)` PCHIP empírica (`terralab.gaia-teff-srgb.v2`) i paràmetre opcional `e_bp_rp` | [`stellar_color.py`](../../../../backend/src/terralab3d/domain/stars/stellar_color.py) |
| Colorimetria SIMBAD B−V | Clamp suau al domini de Ballesteros `[-0.4, 2.0]` sense mutar `b`/`v` | [`photometry.py`](../../../../backend/src/terralab3d/domain/stars/photometry.py) |
| Con profund ràpid i net en gran angular | `request_deep_catalog` vectoritzat en NumPy amb buffering per blocs i llindar dinàmic; tolerància `1e-3` d'ambient; retirada immediata de `stars:deep:camera` en ampliar >1,35× | [`star_coordinator.py`](../../../../backend/src/terralab3d/application/star_coordinator.py), [`observation_coordinator.py`](../../../../backend/src/terralab3d/application/observation_coordinator.py), [`ObservationModeController.ts`](../../../../frontend/src/application/ObservationModeController.ts) |
| Límit visual telescòpic | `telescope_visual_limiting_magnitude` amb obertura, pupil·la de sortida i transmissió `0,85`, publicat a `queryMagnitudeLimit` | [`calculations.py`](../../../../backend/src/terralab3d/domain/optics/calculations.py), [`observation_coordinator.py`](../../../../backend/src/terralab3d/application/observation_coordinator.py) |
| Paràmetres PSF V3 i Moffat β=1.8 | Aurèola interior `1,50% @ 3,0σ` i exterior Moffat `β=1.8` (`0,80% @ 14,0σ`) preservada a `resampled`; sostre real `capSens` a `photoPointPixel` | [`imaging/calculations.py`](../../../../backend/src/terralab3d/domain/imaging/calculations.py), [`cameraPhotometry.ts`](../../../../frontend/src/view/three/cameraPhotometry.ts), [`starShader.ts`](../../../../frontend/src/view/three/shaders/starShader.ts) |
| Revelat sense doble gamma i HDR lineal | `develop()` amb `srgbToLinear(asinh)` i `sensorSingleNoise` invariant al zoom; `renderLinearDisplay` FP16 HDR amb espatlla `knee = 0,85` fora de fotografia | [`CameraImageRenderer.ts`](../../../../frontend/src/view/three/CameraImageRenderer.ts), [`ThreeSceneHostImpl.ts`](../../../../frontend/src/view/three/ThreeSceneHostImpl.ts) |
| Anti-inflament al zoom, traces i picking | `computeStarFovScale` acotat `[0.72, 1.20]` exponent `0,18`; radi Moffat a traces i llindar SNR 2–5 | [`starVisualParams.ts`](../../../../frontend/src/view/three/shaders/starVisualParams.ts), [`StarFieldRenderer.ts`](../../../../frontend/src/view/three/StarFieldRenderer.ts), [`StarPickProvider.ts`](../../../../frontend/src/view/three/picking/StarPickProvider.ts), [`StarTrailLayerRendererImpl.ts`](../../../../frontend/src/view/three/layers/StarTrailLayerRendererImpl.ts) |

## Comparativa visual i fotomètrica (Orió, Bortle 4, catàleg combinat — Iteració 2)

Escenari reproduïble (`2026-12-02T21:00:00Z`, ubicació 41,212403° N / 0,807272° E, NGC/Planck ocults, Via Làctia difusa activa). Informe complet: [`despres-v2-report.json`](despres-v2-report.json).

| Escenari | Mètriques observades (Iteració 2 `despres-v2`) | Fonts profundes | Render (ms) |
| --- | --- | ---: | ---: |
| **Orió — Càmera 123 mm f/1,8 ISO 3200 (29×30 s, 10,96°×7,30°, revelat)** | Hierarquia clara sobre soroll discret: ROI P50 `0`, P90 `5,28`, P99 `68,21`, `gt150=118`; Alnitak `dx=0..12 px`: `237,7 → 145,0 → 76,8 → 44,0 → 14,1 → 4,2 → 1,1` amb halo blau natural | 101.325 (`mlim 17,44`) | 2,2 |
| **Transició 300 mm → 24 mm f/2,0 ISO 1600 (5×15 s, 52,36°×36,22°)** | **`transientDeepCountDuringExpand = 0`** (sense cap rodona central residual); ROI P50 `0,72`, P99 `48,52`, `blueDominant = 1.718`, `warmDominant = 456` | 250.000 (`truncated`, 433.806 cand.) | 3,2 |
| **Espasa d'Orió — Càmera 729,6 mm f/1,8 ISO 800 (29×30 s, revelat)** | Iota Ori nucli saturat + aurèola Moffat blava continua `dx=0..25 px`: `252,9 → 231,0 → 177,4 → 145,2 → 93,1 → 48,1 → 18,1 → 5,9 → 2,1`; `gt150=269` | 2.211 (`mlim 20,79`) | 2,2 |
| **Espasa d'Orió — Telescopi Fotogràfic 800/200 mm (10×20 s)** | Nucli compacte + espícules subtils de 4 braços; ROI P99 `10,99`, `gt150=132` | 1.984 (`mlim 18,89`) | 2,9 |
| **Alnitak / IC 434 — Telescopi Visual 800/200 mm (FOV 4,0° / 1,2°)** | Alnitak amb nucli blanc-blavós, aurèola progressiva i espícules de 4 braços coherents amb l'òptica, `queryMagnitudeLimit=13,36` | — (`V_lim 13,36`) | 1,9–3,2 |
| **Cinturó d'Orió — Ull nu (FOV 45° / 12°)** | `blueDominant = 1.284`, `warmDominant = 20`; estrelles puntuals sense boles de planetari al zoom | — (`V_lim 6,1`) | 2,2–2,8 |

![Orió a 123 mm f/1,8 ISO 3200 29×30 s revelat (Iteració 2: jerarquia clara de Cinturó/Espasa sobre pols estel·lar fina)](despres-v2-orion-123mm-f18-iso3200-870s.png)

![Gran angular 24 mm després de venir de 300 mm (Iteració 2: camp uniforme de 250.000 estrelles sense cap rodona central)](despres-v2-wide-24mm-no-circle.png)

![Espasa d'Orió en Càmera 729,6 mm f/1,8 (Iteració 2: aurèola Moffat β=1.8 amb degradat blau natural)](despres-v2-sword-camera-develop.png)

![Espasa d'Orió en Telescopi Fotogràfic 800/200 mm (Iteració 2: nucli compacte i espícules subtils)](despres-v2-sword-telescope-photo.png)

![Alnitak en Telescopi Visual FOV 4,0° (Iteració 2)](despres-v2-alnitak-telescope-visual-fov4.0.png)

![Cinturó d'Orió a ull nu FOV 45° (Iteració 2)](despres-v2-belt-eye-fov45.png)

També s'han revalidat [`despres-v2-chrome-revelat.png`](despres-v2-chrome-revelat.png) (`orion.browser.mjs`, `errors=[]`) i [`despres-v2-bortle.json`](bortle/despres-v2-bortle.json) (`stellar_bortle.browser.mjs`, monotonia Bortle 1–9 verificada).

## Proves executades (Iteració 2)

```text
python -X utf8 tools/reference_optical_psf.py
python -X utf8 -m pytest backend/tests/test_stellar_color.py backend/tests/test_simbad_step51.py backend/tests/test_reference_camera.py backend/tests/test_stacked_camera.py backend/tests/test_stack_physical_reference.py backend/tests/test_star_catalog_selection.py backend/tests/test_diffuse_sky.py backend/tests/test_observation_step19.py -q --tb=short
cd frontend
npm run build
npm test
npm run typecheck
node src/tests/point_sampling.browser.mjs chrome ../docs/evidencies/pas19.1/realisme-estellar/point-sampling-chrome.json
node src/tests/stacking_gpu.browser.mjs chrome ../docs/evidencies/pas19.1/realisme-estellar/stacking-gpu-chrome.json
node src/tests/stacking_gpu.browser.mjs firefox
node src/tests/camera_develop.browser.mjs chrome ../docs/evidencies/pas19.1/realisme-estellar/develop-gpu-chrome.json
node src/tests/camera_develop.browser.mjs firefox
node src/tests/camera_photometry.browser.mjs chrome ../docs/evidencies/pas19.1/realisme-estellar/photometry-gpu-chrome.json
node src/tests/stellar_realism_compare.browser.mjs http://127.0.0.1:39992 despres-v2 ../docs/evidencies/pas19.1/realisme-estellar chrome
node src/tests/orion.browser.mjs http://127.0.0.1:39992 despres-v2 ../docs/evidencies/pas19.1/realisme-estellar chrome
node src/tests/stellar_bortle.browser.mjs http://127.0.0.1:39992 despres-v2 ../docs/evidencies/pas19.1/realisme-estellar/bortle
```

- **Backend (`pytest`):** 61 superades en 1,98 s; benchmark de `StarCoordinator.request_deep_catalog`: `r=7,5°` en `0,23 s` (94.854 estrelles) i `r=25,0°` en `2,23 s` (250.000 de 1,65 M candidates).
- **Frontend (`build` / `test` / `typecheck`):** `build` i totes les suites unitàries superades (`Paso 19 observation tests passed`); `typecheck` conserva exclusivament els 11 errors previs d'`atmosphere_renderer.test.ts` i `GroundLightsLayerRenderer.ts`.
- **Mostreig subpíxel ([`point-sampling-chrome.json`](point-sampling-chrome.json)):** 12 casos a DPR 1/2, variació màxima de flux `< 0,2%` i error màxim de centroide `< 0,01 px`.
- **PSF Moffat `β=1.8` GPU vs NumPy ([`stacking-gpu-chrome.json`](stacking-gpu-chrome.json)):** 288 casos contra [`referencia-psf.json`](../pleiades/referencia-psf.json) a Chromium i Firefox, error relatiu màxim **3,51%** (< 5%), reducció de soroll √N exacta (`σ_16 / σ_1 = 0,2500`), zero assignacions GPU per frame.
- **Revelat i fotometria GPU ([`develop-gpu-chrome.json`](develop-gpu-chrome.json), [`photometry-gpu-chrome.json`](photometry-gpu-chrome.json)):** 80 casos a Chromium i Firefox amb error màxim **4,67·10⁻⁷** (< 5·10⁻⁵) i preservació cromàtica lineal exacta; ràtio Pogson 10→11 de `2,507`.

## Diagnòstic de M42 (Nebulosa d'Orió) i limitacions existents

- **Absència de textura nebular detallada (M42 / Running Man / IC 434):** inspecció directa verificada sobre `I:\TerraLab\data\sky\milky-way\eso0932a.tif` (`6000 × 3000 px`, `0,06°/px`) i el derivat actiu `eso0932a-diffuse-v3.png` (`3000 × 1500 px`, `u=0,91941, v=0,60768`):
  - A `eso0932a.tif`, el nucli de M42 ocupa tot just una regió de ~`3 × 3 px` brillant (`max [245, 231, 254]`), ja que el panorama públic d'ESO mostra tota l'esfera celeste.
  - En aplicar l'obertura morfològica `21 × 21 px` + suavitzat `σ = 10 px` per separar estrelles a `diffuse_sky.py` (necessari per no introduir punts falsos), M42 queda completament eliminada al derivat `eso0932a-diffuse-v3.png` (valors observats `[0, 0, 0]` dins `±1°` al voltant de M42), i `DeepSkyRenderer` només dibuixa contorns vectorials OpenNGC. Per rigor científic i restricció d'abast, no s'ha sintetitzat cap nebulosa artificial; fer visible M42 en detall fotogràfic requereix incorporar en un futur pas un atles nebular/continu calibrat d'alta resolució (forà del present abast).
- **Profunditat del catàleg local:** Gaia fins a `G = 15` (43,7 M estrelles) i SIMBAD fins a `V ≤ 8`, limitant camps molt profunds (`mlim > 15`). En camps molt amples (`24 mm`, pressupost màxim 250.000 estrelles), la descàrrega de fins a ~180 tesel·les des de disc pot trigar ~2–3 s al backend (~20–30 s de transferència/pujada completa en entorn headless), tot i que el cercle estret antic es retira al moment.
- **Extinció interestel·lar per estrella:** els fitxers NPZ locals no inclouen `ebpminrp_gspphot` ni `ag_gspphot`; `bp_rp_color_temperature` suporta `e_bp_rp` quan un catàleg futur l'aporti, però amb les dades vigents conserva l'enrogiment aparent observat.
- **Detector:** sensor de referència monocrom/tribanda genèric sense matriu Bayer ni corba espectral d'una càmera comercial concreta.
