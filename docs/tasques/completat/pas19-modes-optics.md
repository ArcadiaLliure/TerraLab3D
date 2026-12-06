# Pas 19 — Modes d'observació: ull nu, càmera fotogràfica i telescopi/Scope

> **Estat:** completat. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** modes d'observació: ull nu, càmera fotogràfica i telescopi/scope implementat, verificat i observable en el repositori.

## Descripció funcional

- [x] Selector `eye | camera | telescope` de 36 × 36 px al costat de caminar/volar, amb SVG inline, `aria-label`, `title` i activació per teclat.
- [x] Una sola càmera visual: `CameraRig` conserva pose, pointing i FOV visual en tots els canvis de mode.
- [x] Rectangle de càmera i Scope circular com a overlays GPU retinguts; el clipping no força zoom.
- [x] UI de càmera amb APS-C, Full Frame, perfils personals, sensor, focal, número f, ISO, exposició, transmissió i tracking.
- [x] UI de telescopi amb paràmetres, HUD, moviment fi/ràpid, GoTo de selecció i RA/Dec manual.
- [x] Snapshot científic autoritatiu després de l'arrencada i de cada mutació vàlida; els borradors locals no alteren geometria ni resultats abans de l'acceptació.
- [x] Perfils personals i selecció persistents en JSON atòmic; l'arrencada sempre torna a `eye`.
- [x] Càmera amb `ReferenceCameraModel` V2 d'exposició única, explícit i separat de qualsevol futura magnitud visual telescòpica; V1 es conserva com a oracle històric.
- [x] Profunditat local out-of-core, deduplicació, top-N global incremental, cancel·lació i recurs estable. La [correcció del Pas 5.1](pas5.1-cataleg-estellar-simbad.md) substitueix l'interval fix inicial `(8, photometricLimit]` per identitats residents i cobertura del catàleg, estén les consultes als tres modes i sincronitza revisions en recarregar. [Verificació i límits fotomètrics oberts](../../evidencies/pas5.1/biblioteca-profunditat/README.md).
- [x] Cons profunds, revisions, cancel·lació i picking per connexió, amb protocol 3 i alliberament en desconnectar. L'arrencada del servidor és en ull nu; obrir o reconnectar una vista rep el mode vigent i no el canvia per a les altres. La configuració instrumental continua compartida. [Seguiment i prova Chrome–Firefox simultània](../../evidencies/pas5.1/seguiment-continu/README.md).
- [x] Ownership de traces `explicitSession > cameraPreview > none`, amb recuperació automàtica de la preview.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d).

## Objectiu

Completar la vertical funcional de «modes d'observació: ull nu, càmera fotogràfica i telescopi/scope» de punta a punta, mantenint la separació de responsabilitats i comprovant-ne el rendiment i funcionament observable.

## Dependències

**Depèn de:**
- [Pas 5 — Camp estel·lar Gaia real, fallback i buffers persistents](pas5.md)
- [Pas 6 — Picking estel·lar precís](pas6.md)
- [Pas 13 — Picking real, hover, selecció i inspecció](pas13.md)

**En depenen:**
- [Pas 39 — Anells d’Urà: geometria, fotometria i mode foto](../pendent/pas39-anells-ura.md)
- [Pas 19.1 — Apilat fotogràfic i realisme instrumental](pas19.1-apilat-fotografic.md).
- [Pas 5.1](pas5.1-cataleg-estellar-simbad.md)
- [Subfita 7.4 — Estimació VIIRS i contrast estel·lar](estimacio-viirs-contrast-estel-lar.md)
- [Pas 30 — Plate solving i comparador foto/simulació](../pendent/pas30-plate-solving.md)
- [Pas 37 — Nomenclàtor GeoNames empaquetat](../pendent/pas37-geonames-empaquetat.md)
- [Pas 38 — Homologació final, recuperació i rendiment](../pendent/pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** `CameraRig` és l'única autoritat de pose i FOV visual. El backend ho és dels
perfils, paràmetres instrumentals, geometria òptica, fotometria i estat Gaia.
`ObservationSnapshot` no transporta estat de càmera visual.

Les revisions són independents:

- `observationRevision`: snapshot instrumental i mutacions validades;
- `deepQueryRevision`: consulta Gaia, cancel·lació i `latest-wins`;
- `gotoRevision`: resolució i navegació locals del frontend.

El contracte interoperable és
[`observation-state.schema.json`](../../../contracts/schemas/observation-state.schema.json),
amb `schemaVersion: 1`. Els tipus de frontend són a
[`observation_contracts.ts`](../../../frontend/src/contracts/observation_contracts.ts)
i els models autoritatius a
[`models.py`](../../../backend/src/terralab3d/domain/optics/models.py).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Totes les dimensions requerides són finites i estrictament positives; `null`
només s'admet als camps opcionals declarats.

### Camp i angle sòlid

Per cada dimensió del sensor:

```text
FOV = 2·atan(sensorDimension / (2·focal))
```

Per un rectangle, amb `a=FOVh/2` i `b=FOVv/2`:

```text
Ω = 4·atan((tan(a)·tan(b)) / sqrt(1 + tan²(a) + tan²(b)))  [sr]
```

Per un camp telescòpic circular, `r=trueFOV/2`:

```text
Ω = 2π·(1-cos(r))  [sr]
```

El telescopi inicial 400/80 mm amb ocular 20 mm i AFOV 50° produeix exactament
20×, pupil·la de sortida de 4 mm i camp real de 2,5°.

| Perfil, focal | FOV horitzontal | FOV vertical | Diagonal | Ω |
|---|---:|---:|---:|---:|
| APS-C 23,6 × 15,7 mm, 250 mm | 5,4047° | 3,5970° | 6,4893° | 0,0059188 sr |
| Full Frame 36 × 24 mm, 250 mm | 8,2364° | 5,4962° | 9,8913° | 0,0137725 sr |

### Escala de píxel

Amb dimensions i resolució es deriven `pitchX/Y` i governa `FOV/resolució`.
Sense resolució, un pitch conegut usa `206,265·pitch/focal` arcsec/px. La
coherència amb píxels quadrats es valida al 2 % inclusiu; els píxels no
quadrats exigeixen pitch X/Y o derivación completa de dimensions i resolució.

### Càmera V2 de referència — correcció del Pas 5.1

La [revisió de seguiment i continuïtat](../../evidencies/pas5.1/seguiment-continu/README.md) completa el seguiment sideral sense selecció i la compensació de rotació; el pan reancora i el zoom conserva el centre. El camp resident es manté durant les renovacions i se substitueix quan la nova versió és completa. El backend conserva el marge de cobertura. `CameraImageRenderer` compon fonts i fons en un target lineal persistent FP16, amb una única corba de visualització i gamma de sortida. L'halo individual de presentació redistribueix com a màxim l'1% del flux de les fonts intenses; no altera el límit SNR ni el catàleg. La màscara i el HUD queden després de la passada. Aquest comportament substitueix la lectura directa sense corba de la primera fita següent, conservada com a traça històrica.

La [fita del 2 de desembre de 2026](../../evidencies/pas5.1/camera-fotografia/README.md) substitueix V1 en el coordinador. El senyal segueix Pogson i àrea·temps·transmissió; la profunditat es deriva de SNR=5, amb detector explícit. ISO és guany digital. Punts i traces comparteixen flux V, extinció diferencial, PSF, SNR, projecció perspectiva, oclusió i retall rectangular. El con cobreix el límit amb seguiment; sense seguiment, la detecció GPU/CPU usa la longitud real dependent de la declinació i el límit mostrat és el conservador de l'equador. El panorama NASA que encara conté fonts febles s'exclou de càmera, i el fons nocturn mitjà deriva del senyal de cel del detector de referència. No simula nebuloses, apilat ni una càmera comercial calibrada.

`observation-state.schema.json` admet V1/V2 i exigeix els termes de detector de V2. La consulta profunda usa la transformació celeste autoritativa, separada de l'SLERP visual; un marge cobert pel con evita consultes per tick sense conservar camps anteriors als salts temporals. El formulari captura l'edició abans del debounce i la preserva davant snapshots intermedis. La màscara exterior és negra i el daurat només marca el contorn.

### PhotographicLimitingMagnitudeModelV1 — oracle històric substituït

Domini: estimació empírica de detecció puntual, no radiometria absoluta ni
simulació RAW. Unitats: focal i diàmetre en mm, exposició en segons, ISO
adimensional i pèrdues en magnituds.

```text
D = focalMm/fNumber
T_atmosphere = 10^(-0.4·atmosphericLossMag)
T_total = T_optics·T_atmosphere
capturedPhotonIndex = D²·t·T_total
s = log2(ISO/100)

G_iso = 1.25·log10(ISO)                                      si ISO≤100
G_iso = 2.5 + 1.25·log10(2)·(min(s,3)+0.25·max(0,s-3))      si ISO>100
P_short = 0                                                   si t≥5
P_short = 1.6·log10(5/t)                                     si t<5
L_sky = max(0, 7.6-eyeLimitMagnitude)

m_raw = 3.4 + 2.5·log10(D²) + 1.25·log10(t) + G_iso
        + 2.5·log10(T_total) - P_short
estimatedLimit = clamp(m_raw-L_sky, -12, 22)
```

La UI etiqueta el resultat com **«Magnitud límit estimada»**. L'atmosfera
només entra a `T_total`; ISO no modifica `capturedPhotonIndex`.

| Focal / f / ISO / t | Magnitud estimada | Índex de fotons |
|---|---:|---:|
| 250 / 4 / 800 / 2 s | 14,0478 | 6.498,15 |
| 250 / 4 / 800 / 10 s | 15,5583 | 32.490,77 |
| 250 / 2,8 / 800 / 2 s | 14,8224 | 13.261,54 |
| 400 / 4 / 800 / 2 s | 15,0684 | 16.635,28 |

## Errors, cancel·lació i recursos

- [x] Presets integrats immutables.
- [x] IDs personals `camera:user:<uuid>`.
- [x] `selectedCameraProfileId` persisteix; mode i paràmetres de presa no.
- [x] Eliminar el perfil actiu selecciona APS-C.
- [x] Un JSON corrupte es conserva intacte, produeix avís recuperable i no bloqueja `eye`.
- [x] Sense Gaia es conserva el catàleg resident i s'informa de degradació.
- [x] La profunditat fotogràfica només filtra estrelles, mai DSO estesos.

## Tasques

- [x] Implementació i integració completa de modes d'observació: ull nu, càmera fotogràfica i telescopi/scope.

## Criteri de sortida

- [x] Els tres modes són observables i l'ull nu conserva el comportament anterior.
- [x] Càmera i telescopi projecten camps físicament derivats sense segon zoom.
- [x] Perfils, previsualització, Scope, HUD, moviment i GoTo estan connectats punta a punta.
- [x] Gaia és cancel·lable, `latest-wins`, estable i acotada.
- [x] No hi ha round-trip científic per frame ni assignacions GPU per frame.
- [x] Tots els recursos i listeners nous tenen propietari, restauració i `dispose`.
- [x] Proves, captures, fórmules i mètriques són reproduïbles.

## Proves i evidències obligatòries

La verificació vigent de V2 és a [càmera, PSF i Firefox/Chromium](../../evidencies/pas5.1/camera-fotografia/README.md). La llista següent conserva l'homologació original del Pas 19; no implica que el `typecheck` global actual passi, perquè hi ha 11 errors previs documentats.

- [x] ### Automatització
- [x] `pytest`: 140 proves de backend, incloses 12 del Pas 19.
- [x] `npm test`: totes les suites frontend, inclosa `observation_step19.test.ts`.
- [x] `npm run typecheck` i `npm run build`.
- [x] `python tools/validate_skeleton.py`.
- [x] `python tools/check_doc_links.py`.
- [x] Esquema JSON parsejat i `git diff --check` net.
- [x] La cobertura específica inclou números òptics, angle sòlid, pitches quadrats i
- [x] no quadrats, frontera del 2 %, nul·labilitat, vectors dorats del model V1,
- [x] invariància ISO/fotons, persistència/corrupció, interval Gaia, deduplicació,
- [x] top-N global, cancel·lació, overlays, clipping, cercle en píxels, clau
- [x] científica i precedència de traces.
- [x] ### Recorrregut real i captures
- [x] El script reproduïble
- [x] [`capture_step19.mjs`](../../../frontend/tools/capture_step19.mjs) va recórrer
- [x] `eye → camera → telescope → eye` a 1440 × 900 contra l'entrypoint real.
- [x] [Ull nu](../../evidencies/pas19/eye.png)
- [x] [Càmera APS-C](../../evidencies/pas19/camera.png)
- [x] [Telescopi](../../evidencies/pas19/telescope.png)
- [x] Botó mesurat a 36 × 36 px, amb `aria-label` i `title` vigents.
- [x] HUD càmera: `5,40° × 3,60°`, magnitud estimada `14,05`.
- [x] HUD telescopi: `20,0×`, pupil·la `4,0 mm`, camp `2,50°`.
- [x] 120 frames: P50 `6,8 ms`, P95 `9,0 ms`; zero errors de navegador.
- [x] Gaia real: 46.295 estrelles seleccionades, 1.481.440 bytes, 327,8 ms en la consulta de major volum observada; recurs únic i acotat.
- [x] El smoke prolongat va detectar que una primera versió incloïa la generació de
- [x] transformació celeste a la clau Gaia. Es va retirar i es va afegir una prova de
- [x] regressió: cap tick temporal, zoom, resize o DPR torna a consultar Gaia.

## Fora d'abast

Mode prismàtics, segon motor de zoom, catàleg comercial de càmeres/objectius,
ASCOM/Alpaca/INDI, plate solving, RAW, HDR/autoexposure físic i calibratge
fotomètric absolut.

## Instrucció per a Codex

Pas 19 completat amb èxit. Consultar el següent pas assenyalat a `docs/README.md`.

## Treball pendent

Cap després del criteri de sortida.
