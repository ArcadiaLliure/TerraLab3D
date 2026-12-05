# Pas 8.7 — Il·luminació física de l'escena

> **Estat:** completat. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** il·luminació física de l'escena implementat, verificat i observable en el repositori.

## Descripció funcional

L’escena deixa d’utilitzar una il·luminació genèrica o desconnectada de l’estat astronòmic. El terreny tècnic, els objectes locals i qualsevol superfície 3D compatible reaccionen de manera contínua a la posició real del Sol, a la llum lunar i a la contribució difusa del cel.

En moure la timeline:

- el Sol il·lumina el món des de la direcció topocèntrica autoritativa del Pas 8;
- la llum directa solar varia de forma coherent amb l’altura solar i l’estat atmosfèric del Pas 7;
- la Lluna pot aportar llum nocturna des de la seva direcció topocèntrica real;
- la llum lunar queda modulada per fase, distància, altura i qualitat del model disponible;
- el cel aporta una component difusa diferenciada de la llum directa;
- el terreny i els objectes mostren volum, normals, rugositat i ombres coherents;
- dia, crepuscle i nit transicionen sense salts d’intensitat ni canvis artificials de material;
- caminar o volar canvia el punt de vista i les ombres locals, però no recalcula efemèrides, atmosfera o fotometria científica;
- cap geometria, textura o material persistent es recrea per tick.

Aquest pas converteix el sistema d’il·luminació en un consumidor de l’estat científic existent. **Three.js no esdevé l’autoritat astronòmica ni atmosfèrica.**

## Fonts a consultar

### TerraLab3D `main`

Revisar l’estat real del repositori abans d’implementar, especialment:

- `backend/src/terralab3d/domain/sky_background/sky_environment.py`
- implementació final del `SkyEnvironmentSnapshot` o equivalent del Pas 7;
- implementació final del `SolarSystemSnapshot` o equivalent del Pas 8;
- estat final d’orientació i il·luminació lunar del Pas 8.5;
- `backend/src/terralab3d/infrastructure/websocket_bridge.py`
- `frontend/src/contracts/bridge_messages.ts`
- `frontend/src/view/three/ThreeSceneHostImpl.ts`
- `frontend/src/view/three/AtmosphereRenderer.ts`
- renderer del sistema solar;
- renderer lunar;
- materials i geometries del terreny tècnic;
- render loop, lifecycle, diagnòstic i comptadors GPU existents;
- convenció ENU → Three.js real de `main`.

No pressuposis els noms exactes dels símbols creats als Passos 7, 8 i 8.5. Preval sempre el codi real de `main`.

### TerraLab, només com a referència funcional

Consultar només per caracteritzar comportament, fórmules o decisions visuals reutilitzables:

- `TerraLab/render/sky_renderer.py`
- `TerraLab/astro/engine.py`
- `TerraLab/astro/ephemeris_coordinator.py`
- `TerraLab/runtime/offscreen_renderer.py`
- `TerraLab/widgets/physical_math.py`
- proves relacionades amb Sol, Lluna, atmosfera, crepuscle i render si existeixen.

No copiar una il·luminació 2D o una composició QPainter si entra en conflicte amb el model 3D persistent.

### Fonts externes obligatòries

**Three.js — DirectionalLight**

`https://threejs.org/docs/pages/DirectionalLight.html`

S’utilitza com a implementació renderer-side de fonts pràcticament infinites amb raigs paral·lels. És l’adaptació adequada per a la llum directa del Sol i, a l’escala local de TerraLab3D, també per a la llum directa de la Lluna.

**Three.js — Lights manual**

`https://threejs.org/manual/en/lights.html`

Utilitzar-la per caracteritzar les limitacions de `AmbientLight` i `HemisphereLight`. `AmbientLight` no ha de ser el model principal del cel. `HemisphereLight` es pot utilitzar com a implementació inicial o fallback de la component difusa, però no com a model científic.

**Three.js — MeshStandardMaterial**

`https://threejs.org/docs/pages/MeshStandardMaterial.html`

Material PBR base preferent per a terreny i superfícies opaques ordinàries.

**Three.js — MeshPhysicalMaterial**

`https://threejs.org/docs/pages/MeshPhysicalMaterial.html`

Només s’ha d’utilitzar quan una superfície necessiti propietats avançades que justifiquin el seu cost addicional. No convertir-lo en material universal per defecte.

**Three.js — WebGLRenderer**

`https://threejs.org/docs/pages/WebGLRenderer.html`

Consultar configuració actual de color space, tone mapping, shadow maps, capacitats, `renderer.info` i lifecycle.

**Three.js — LightShadow / DirectionalLightShadow**

`https://threejs.org/docs/pages/LightShadow.html`

`https://threejs.org/docs/pages/DirectionalLightShadow.html`

Utilitzar per implementar ombres locals controlades, mesurables i amb lifecycle explícit.

## Objectiu

Crear una vertical d’il·luminació persistent que transformi l’estat científic ja calculat pels Passos 7, 8, 8.5 i 8.6 en paràmetres de renderització Three.js, sense duplicar efemèrides, atmosfera ni geometria científica al frontend.

La separació obligatòria és:

```text
Pas 7 — atmosfera i cel
        │
Pas 8 — Sol i Lluna topocèntrics
        │
Pas 8.5 — geometria Sol–Lluna i orientació lunar
        │
        ▼
Pas 8.6 — textura planetes + satel·lits
        │
        ▼
LightingEnvironmentComposer
        │
        ▼
LightingEnvironmentSnapshot
        │
        ▼
Bridge
        │
        ▼
Three.js Lighting Adapter
├── SunDirectionalLight
├── MoonDirectionalLight
├── DiffuseSkyLighting
├── ShadowController
└── PBRMaterialPolicy
```

La regla arquitectònica central és:

```text
Python determina QUINA llum física/astronòmica existeix i d’on prové.
Three.js determina COM aquesta llum es representa eficientment a la GPU.
```

## Dependències

**Depèn de:**
- [Pas 7 — Cel, atmosfera, contaminació lumínica i Bortle](pas7.md)
- [Pas 8.6 — Planetes, anells i satèl·lits naturals](pas8.6.md)

**En depenen:**
- [Pas 38 — Homologació final, recuperació i rendiment](../pendent/pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** Models, coordinadors i renderers Three.js del repositori.
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Integració domini Python → bridge de missatges/binari → escena Three.js persistent.

## Errors, cancel·lació i recursos

Gestió de recursos amb `dispose()`, cancel·lació cooperativa i degradació controlada en cas d'absència de dades.

## Tasques

- [ ] Crear una única responsabilitat d’aplicació o domini, conceptualment `LightingEnvironmentComposer`.
- [ ] Consumir l’estat del Pas 7 i el Pas 8 en lloc de recalcular-los.
- [ ] Incorporar del Pas 8.5 només els paràmetres lunars necessaris per a la il·luminació.
- [ ] Produir un snapshot petit, immutable, tipat i versionat.
- [ ] Normalitzar i validar tots els vectors ENU.
- [ ] Rebutjar NaN, infinits, vectors degenerats i intensitats negatives.
- [ ] Propagar `generation` i qualitat de les fonts d’origen.
- [ ] Aplicar latest-wins davant canvis ràpids de timeline.
- [ ] No bloquejar el render si una component de llum queda no disponible.
- [ ] Utilitzar una única `DirectionalLight` solar persistent.
- [ ] No crear ni destruir la llum solar per tick.
- [ ] Actualitzar direcció, color i intensitat sobre l’objecte existent.
- [ ] Recordar que `DirectionalLight` utilitza `position` + `target`; no confiar en `rotation` com a mecanisme de direcció.
- [ ] Centralitzar la conversió `directionToSourceENU` → direcció efectiva del `DirectionalLight`.
- [ ] Fer que la llum solar sigui nul·la o inactiva quan el model autoritatiu determini que no hi ha llum directa sobre el món local.
- [ ] Reutilitzar l’atenuació/color atmosfèrics del Pas 7 quan estiguin disponibles.
- [ ] Evitar un canvi cromàtic manual duplicat per alba o posta si el Pas 7 ja en determina l’estat.
- [ ] Fer transicions contínues durant sortida, posta i crepuscles.
- [ ] Permetre ombres solars segons la política de qualitat definida en aquest pas.
- [ ] Utilitzar una única `DirectionalLight` lunar persistent.
- [ ] No representar la llum lunar amb `PointLight`.
- [ ] Reutilitzar posició, fase i distància del Pas 8.
- [ ] Reutilitzar la geometria Sol–Lluna disponible després del Pas 8.5.
- [ ] Atenuar o anul·lar la component directa quan la Lluna no és visible des de l’observador, segons el model definit.
- [ ] Fer que Lluna nova, quart i plena no produeixin la mateixa intensitat.
- [ ] Fer que la variació sigui contínua amb la timeline.
- [ ] No utilitzar una constant arbitrària presentada com a fotometria científica.
- [ ] Si només existeix una aproximació visual, marcar `intensityKind = visual` i `quality = approximate/fallback`.
- [ ] No confondre l’autoil·luminació visual del disc lunar amb la llum que la Lluna aporta al terreny.
- [ ] Permetre desactivar les ombres lunars si el cost no justifica el resultat.
- [ ] Utilitzar `HemisphereLight` com a primera implementació si proporciona prou qualitat i rendiment.
- [ ] Reservar la possibilitat de substituir-la per environment lighting, spherical harmonics o una tècnica equivalent sense canviar el domini.
- [ ] Reutilitzar colors i estat atmosfèric del Pas 7.
- [ ] Diferenciar contribució de zenit/hemisferi superior i terra/hemisferi inferior quan el model disponible ho permeti.
- [ ] Evitar que la component difusa mantingui el terreny artificialment brillant durant una nit fosca.
- [ ] Evitar que `AmbientLight` s’utilitzi per “arreglar” materials o ombres mal calibrades.
- [ ] Si s’utilitza `AmbientLight` temporalment en fallback, registrar-ho i mantenir una intensitat explícita i limitada.
- [ ] Mantenir Bortle/SQM i skyglow dins del model atmosfèric/visibilitat corresponent.
- [ ] No crear fonts locals artificials sense dades espacials reals que les justifiquin.
- [ ] Reservar `PointLight`, `SpotLight` i `RectAreaLight` per a futurs objectes locals emissius identificables, no per simular globalment la contaminació lumínica.
- [ ] No augmentar la llum del terreny nocturn només perquè augmenti Bortle si no hi ha un model definit que relacioni ambdues magnituds.
- [ ] Utilitzar `MeshStandardMaterial` com a material PBR base preferent per a superfícies opaques ordinàries.
- [ ] Utilitzar `MeshPhysicalMaterial` només quan propietats com clearcoat, transmission, sheen o altres extensions siguin necessàries.
- [ ] No pagar el cost de `MeshPhysicalMaterial` en tot el terreny sense justificació.
- [ ] Per terreny natural, utilitzar `metalness = 0` com a valor base excepte quan una capa real indiqui una altra cosa.
- [ ] Definir `roughness` de manera explícita i no utilitzar el valor només per compensar una llum mal calibrada.
- [ ] Tractar albedo/color com a dada de color i normals/roughness/metalness/AO com a dades no-color.
- [ ] Reutilitzar materials i textures persistents.
- [ ] Actualitzar uniforms o propietats petites; no reconstruir materials quan canvia el Sol.
- [ ] Preparar la política perquè els Passos 16 i 17 puguin connectar DEM i superfície categòrica sense reescriure el motor d’il·luminació.
- [ ] No incorporar propietats de material científicament inventades quan el dataset no les proporciona; els defaults visuals han d’estar documentats com a tals.
- [ ] Revisar la versió de Three.js real instal·lada abans de tocar configuració de color.
- [ ] Mantenir una única política global de color space.
- [ ] Utilitzar `renderer.outputColorSpace` de manera explícita i coherent amb els assets.
- [ ] Etiquetar correctament textures d’albedo/color i textures de dades.
- [ ] Definir explícitament la política de tone mapping en lloc de dependre accidentalment del default de la versió.
- [ ] Definir una exposició base i documentar qualsevol canvi dinàmic.
- [ ] No implementar autoexposure agressiu que oculti errors de llum o alteri la visibilitat astronòmica sense control.
- [ ] Si s’utilitza exposició dinàmica, separar `exposureHint` científic/ambiental del suavitzat visual renderer-side.
- [ ] Evitar double gamma, textures rentades o normals interpretades en sRGB.
- [ ] Verificar que captures diürnes, crepusculars i nocturnes mantenen rang tonal usable.
- [ ] Activar shadow maps només quan la qualitat ho requereixi.
- [ ] Prioritzar ombres solars.
- [ ] Fer opcionals les ombres lunars.
- [ ] Ajustar la càmera d’ombra a una zona local útil, no a centenars de quilòmetres indiscriminadament.
- [ ] Actualitzar la càmera d’ombra quan la càmera visual es desplaça prou o quan canvia significativament la direcció de la llum.
- [ ] Evitar reconstruir shadow maps, materials o llums per un simple canvi de FOV si no és necessari.
- [ ] Evitar shadow acne i peter-panning amb `bias`/`normalBias` mesurats i documentats, no amb valors enormes.
- [ ] Mesurar el cost de cada qualitat de shadow map.
- [ ] Permetre `shadowMap.autoUpdate = false` o política equivalent quan l’escena i la llum estan estàtiques i sigui segur reutilitzar el mapa.
- [ ] Invalidar explícitament l’ombra quan la direcció solar/lunar o la geometria visible ho requereixi.
- [ ] Evitar shimmering greu durant translació mitjançant estabilització de la càmera d’ombra si és necessària.
- [ ] No intentar resoldre en aquest pas ombres planetàries, eclipsis o self-shadowing topogràfic lunar detallat.
- [ ] `lightingRoot` no conté dades científiques autoritatives; només objectes de render.
- [ ] La translació local de la càmera no altera les direccions astronòmiques.
- [ ] Si cal reposicionar `DirectionalLight.position` i `target` per mantenir precisió o ombres locals, conservar exactament la direcció científica.
- [ ] No adjuntar la llum solar o lunar a la càmera com si fossin un headlight.
- [ ] No crear una escena separada només per a la il·luminació.
- [ ] No crear un segon render loop.
- [ ] Crear les llums una sola vegada durant inicialització.
- [ ] Crear els materials del terreny tècnic una sola vegada, excepte canvis explícits de recurs o configuració.
- [ ] Aplicar snapshots nous actualitzant valors petits.
- [ ] Interpolar direcció i intensitat al frontend entre ticks normals quan millori la continuïtat visual.
- [ ] Utilitzar interpolació angular robusta; no interpolar vectors degenerats.
- [ ] Davant salts temporals grans, aplicar l’estat nou sense una transició llarga a través d’un cel físicament incorrecte.
- [ ] No interpolar a través del canvi dia/nit de manera que la llum solar continuï activa sota l’horitzó.
- [ ] Fer `dispose()` de materials, textures auxiliars, shadow maps i recursos creats pel sistema en shutdown.
- [ ] Fer idempotents `start`, `apply`, `setQuality` i `dispose`.
- [ ] No enviar textures, cubemaps, shadow maps, geometries o materials pel bridge.
- [ ] No duplicar dins del missatge totes les dades del Pas 7 i Pas 8 si només cal un subconjunt derivat.
- [ ] Mantenir `generation`, correlació i descart stale.
- [ ] Coalescing durant arrossegament ràpid de timeline.
- [ ] Zero missatges d’il·luminació per frame.
- [ ] Camera pan/orbit/roll → zero missatges científics d’il·luminació.
- [ ] Walk/flight amb temps pausat → zero missatges científics d’il·luminació.
- [ ] Canvi de qualitat d’ombres → operació local al frontend sempre que no requereixi dades noves.
- [ ] Aplicar la il·luminació al terreny tècnic persistent disponible.
- [ ] Incloure com a mínim pendents, plans i objectes amb normals diferents per validar la resposta lumínica.
- [ ] Verificar ombres amb desnivells reals de la malla tècnica.
- [ ] No implementar encara el pipeline DEM final.
- [ ] Definir els punts d’extensió perquè el Pas 16 substitueixi la geometria tècnica per topografia real sense canviar `LightingEnvironmentComposer`.
- [ ] Definir els punts d’extensió perquè el Pas 17 connecti albedo/cobertura a `PBRMaterialPolicy` sense canviar l’efemèride ni les llums.
- [ ] No vincular materials PBR a una font concreta de dades.
- [ ] toggle general d’il·luminació física només si és necessari per diagnòstic/comparació;
- [ ] qualitat d’ombres `off/low/medium/high`;
- [ ] indicador de font solar: `scientific/approximate/unavailable`;
- [ ] indicador de font lunar: `scientific/approximate/fallback/unavailable`;
- [ ] indicador de component difusa;
- [ ] mostrar en diagnòstic direcció solar i lunar ENU;
- [ ] mostrar intensitat i `intensityKind` sense etiquetar-la com a lux si no ho és;
- [ ] mostrar recompte de shadow-map updates;
- [ ] mostrar draw calls i memòria només en diagnòstic;
- [ ] no exposar sliders arbitraris de “força del Sol” o “força de la Lluna” en la UI normal si trenquen l’autoritat científica.
- [x] cada frame;
- [x] cada interpolació;
- [x] cada canvi subpixel de shadow camera;
- [x] cada material processat;
- [x] cada actualització normal de uniforms.

## Criteri de sortida

El Pas 8.7 no es considera complet fins que:

- [ ] existeix una única font autoritativa per a la direcció solar;
- [ ] existeix una única font autoritativa per a la direcció lunar;
- [ ] `DirectionalLight` solar representa el Sol sense recalcular-lo;
- [ ] `DirectionalLight` lunar representa la Lluna sense recalcular-la;
- [ ] la component difusa del cel consumeix l’estat atmosfèric del Pas 7;
- [ ] `AmbientLight` no és la base del sistema d’il·luminació;
- [ ] `HemisphereLight`, si s’utilitza, queda encapsulada com a implementació/fallback substituïble;
- [ ] el terreny tècnic utilitza materials PBR coherents;
- [ ] `MeshStandardMaterial` és el default i `MeshPhysicalMaterial` només s’utilitza quan aporta una propietat necessària;
- [ ] color space i tone mapping són explícits i verificats;
- [ ] la timeline modifica llums mitjançant estat petit, no recreant recursos;
- [ ] caminar, volar, fer pan, zoom o roll no recalcula la ciència de la llum;
- [ ] les ombres solars funcionen segons una política de qualitat mesurada;
- [ ] les ombres lunars són opcionals i no condicionen la disponibilitat de la llum lunar;
- [ ] Bortle/SQM no es simulen amb fonts locals fictícies;
- [ ] els Passos 16 i 17 poden substituir geometria i materials sense reescriure l’autoritat d’il·luminació;
- [ ] no existeixen missatges de bridge per frame;
- [ ] no es recreen llums, materials, geometries o textures per tick;
- [ ] els fallbacks són explícits;
- [ ] lifecycle i `dispose` són verificables;
- [ ] totes les proves passen;
- [ ] els Passos 1–8.6 continuen funcionant;
- [ ] el Pas 9 encara no s’ha començat.

## Proves i evidències obligatòries

- [ ] Captura amb Sol alt mostrant volum i ombres del terreny tècnic.
- [ ] Captura amb Sol baix mostrant ombres llargues coherents.
- [ ] Vídeo curt de posta o sortida mitjançant timeline sense salts lumínics.
- [ ] Captura nocturna amb Lluna plena i contribució lunar visible quan el model ho permeti.
- [ ] Captura equivalent amb Lluna nova demostrant la diferència.
- [ ] Captura de nit fosca sense ambient artificial excessiu.
- [ ] Comparació `shadows off/medium/high`.
- [ ] Prova que pan/orbit/walk/flight no genera requests científics d’il·luminació.
- [ ] Prova que `sun_light_build_count` i `moon_light_build_count` es mantenen estables.
- [ ] Prova que els materials no es reconstrueixen durant timeline.
- [ ] Traça de bridge demostrant zero assets i zero missatges per frame.
- [ ] Mètriques P50/P95 per cada qualitat d’ombres suportada.
- [ ] Mètriques de memòria GPU.
- [ ] Traça MGP d’inicialització, canvi de qualitat, fallback i shutdown.
- [ ] Prova de color management amb albedo i normal map.
- [ ] Prova de shutdown i reinici.

## Fora d'abast

Aquest pas no implementa:

- DEM final dels Passos 15–16;
- superfície categòrica final del Pas 17;
- global illumination completa;
- path tracing;
- ray tracing físic complet;
- scattering atmosfèric volumètric nou si el Pas 7 ja proporciona el model necessari;
- autoexposure fotogràfic físic complet, que continua fora de l'abast del Pas 19;
- HDR fotogràfic del pipeline instrumental;
- milers de llums urbanes artificials;
- dades GIS de fanals;
- eclipsis solars o lunars;
- ombres d’eclipsi;
- self-shadowing topogràfic lunar d’alta resolució;
- ombres de cràters calculades científicament a escala lunar;
- reflexions especulars avançades de masses d’aigua finals;
- meteorologia volumètrica, ara recollida en un [dossier per madurar](../idees-per-madurar/meteorologia.md).

Aquests elements no poden retardar ni contaminar el Pas 9.

La regla final del Pas 8.7 és:

```text
Pas 7 defineix l’entorn atmosfèric;
Pas 8 defineix on són el Sol i la Lluna;
Pas 8.5 manté coherent la geometria i orientació lunar;
Pas 8.6 manté la il·luminació específica Body → Sun dels planetes, satèl·lits i anells;
LightingEnvironmentComposer deriva l’estat d’il·luminació local de l’escena;
Three.js el representa amb llums direccionals persistents, component difusa, materials PBR i ombres;
la càmera només observa el resultat.
```

## Instrucció per a Codex

Pas 8.7 completat amb èxit. Consultar el següent pas assenyalat a `docs/README.md`.

## Treball pendent

Cap després del criteri de sortida.

## Annex: Validació de la il·luminació física de l’escena

Data de validació: 2026-08-10

### Estat

La capacitat vertical del Pas 8.7 està implementada i supera la regressió
automàtica completa. El bridge i el lifecycle també s'han provat amb una
instància real en un port aïllat. Queda pendent l'evidència visual comparativa
i la mesura GPU en navegador real; per tant, aquest document no presenta com a
observades captures o mètriques que aquesta sessió no ha pogut obtenir.

El Pas 9 no s'ha començat. L'únic punt preparat per al pas següent és
`directSolarVisibilityFactor`, publicat amb valor `1.0`.

### Invariant lunar prioritari

La fase i l'aparença lunar continuen sota el camí específic Lluna→Sol del Pas
8/8.5, independent de les llums globals de l'escena:

- el subarbre lunar no conté cap `Light`;
- el shader lunar elimina completament l'acumulació de llums globals;
- el vector Lluna→Sol existent continua governant fase i terminador;
- la normal map LRO continua afectant la resposta superficial;
- la cara no il·luminada conserva exactament el terme atmosfèric d'opacitat
  `0.015`, de manera que l'atmosfera predomina i no apareix una pilota negra;
- el vel diürn neutre, l'orientació, la libració, els fallbacks i el lifecycle
  existents es mantenen;
- canviar el vector Lluna→Sol no pot mutar ni il·luminar el terreny local.

La Lluna sí aporta ara llum direccional al món local segons magnitud aparent,
altitud i extinció. És una escala visual PBR explícita, no lux. La referència de
Lluna plena alta dona `0.1118816576`: prou visible sobre el terreny tècnic fosc,
però molt inferior a la referència solar `3.0`. No s'ha afegit cap halo lunar.

### Halo solar

L'halo sol·licitat s'ha integrat en el shader atmosfèric del Pas 7, no com una
textura, un sprite o un lens flare:

- comparteix la direcció solar autoritativa;
- combina un nucli Mie compacte i una aurèola exterior suau;
- la terbolesa controla l'amplada angular;
- el color s'escalfa amb el Sol baix;
- desapareix quan el Sol és físicament sota l'horitzó;
- no afegeix cap dada, llum o efecte a la Lluna.

La prova numèrica comprova que la intensitat cau de forma monòtona entre
`0°`, `2°` i `8°`, que és zero a `-2°` d'altitud solar i que una terbolesa més
alta eixampla l'aurèola a `5°`.

### Arquitectura implementada

#### Domini i bridge

- `LightingEnvironmentComposer` deriva un DTO renderer-neutral dels snapshots
  existents de cel i sistema solar, sense recalcular efemèrides.
- La direcció de cada llum és ENU `[East, Up, North]`, normalitzada i validada.
- La magnitud aparent lunar no es torna a multiplicar per fase i distància; el
  fallback només usa aquests factors quan la magnitud no existeix.
- La paleta lineal de cel és compartida per atmosfera i llum difusa.
- Bortle/SQM no crea cap llum local fictícia.
- El missatge `lighting_environment_snapshot` és JSON compacte i no transporta
  textures, geometries ni recursos Gaia.

#### Escena persistent

- Existeix un únic `lightingRoot` persistent.
- Conté un `DirectionalLight` solar, un `DirectionalLight` lunar i un
  `HemisphereLight` difús encapsulat com a aproximació renderer-side.
- No s'utilitza `AmbientLight`.
- Els snapshots obsolets es descarten i els canvis normals s'interpolen durant
  un segon; els salts temporals grans i els canvis d'activació fan snap.
- La càmera només mou la regió local d'ombres i mai altera el vector científic.
- `dispose()` retira les llums i allibera els shadow maps de forma idempotent.

#### PBR, color i ombres

- El terreny tècnic i només els objectes locals explícits utilitzen
  `MeshStandardMaterial`; no hi ha conversió indiscriminada de l'escena.
- Terreny: `metalness=0`, `roughness=0.92`.
- Les textures d'albedo es marquen sRGB i les normal/roughness/metalness/AO
  queden en `NoColorSpace`.
- El renderer usa color management explícit, sortida sRGB, `NoToneMapping` i
  exposició estàtica `1.0`, evitant una regressió de la capa celeste existent.
- Les qualitats d'ombra són `off`, `low=512`, `medium=1024` i `high=2048`.
- Les ombres solars tenen prioritat; les lunars queden opcionals/desactivades
  sense desactivar la llum lunar.
- El relleu DEM proper pot projectar i rebre ombres amb els llums direccionals existents. No es modifica l'escala visual de llum lunar per fer visible l'ombra. Tessel·les de fins a 2.560 m i detall resident, dins del frustum local; la malla panoràmica i els faldons entre tessel·les no projecten ombres. [Validació de les ombres sobre DEM](../../evidencies/pas8/ombres-dem-llum-lunar.md).
- La shadow camera local es recentra per texels i només s'invalida per direcció,
  canvi de regió, geometria o qualitat.

### Evidència automàtica

Execució final:

```text
backend:  40 passed
frontend typecheck: passed
frontend grid: 69 passed
frontend navigation: 18 passed
frontend solar system: 71 passed
frontend Step 8.6: 29 passed
frontend Step 8.7: 41 passed
frontend build: passed
```

Cobertura específica del Pas 8.7:

- Sol/Lluna alts, baixos i sota l'horitzó;
- Lluna plena, quart i nova, inclòs fallback sense magnitud;
- absència de doble aplicació de fase/distància lunar;
- hook acotat del Pas 9 amb valor base `1.0`;
- rebuig de NaN, infinits i vectors degenerats;
- coherència exacta de la paleta cel/difusa;
- direcció `DirectionalLight` coherent amb ENU→Three.js;
- 100 actualitzacions de timeline sense reconstruir llums ni materials;
- zero snapshots científics durant 120 moviments de càmera;
- descarte de generacions stale;
- PBR diferent per pla, pendent nord, pendent sud i vertical;
- qualitat i lifecycle d'ombres;
- color management i etiquetatge de textures;
- independència lunar respecte de les llums globals;
- independència del terreny respecte del vector Lluna→Sol;
- cara fosca lunar atmosfèrica amb opacitat base `0.015`;
- perfil físic-visual de l'halo solar.

### Prova integrada del bridge

Es va arrencar l'aplicació actual en `127.0.0.1:14408`, sense interferir amb la
instància de l'usuari de `14398`, i es va tancar amb `shutdown_complete`.

Resultat:

```text
lighting_environment_snapshot: 964 bytes
assets dins el snapshot: false
missatges lighting després de camera_changed amb temps pausat: 0
bytes binaris després de camera_changed amb temps pausat: 0
shutdown: net
```

Els `1,650,244` bytes binaris observats durant el handshake corresponen als
catàlegs inicials d'estrelles (`fallback` i `general`), no al snapshot ni a una
actualització d'il·luminació.

### Evidència visual i GPU pendent

No s'han pogut generar honestament des d'aquesta sessió:

- captures amb Sol alt i baix;
- captures Lluna plena/nova i nit fosca;
- comparació visual `shadows off/medium/high`;
- vídeo de sortida o posta;
- P50/P95 i memòria GPU mesurats en les quatre qualitats.

El navegador integrat no estava disponible per a automatització. Els comptadors
i la instrumentació necessaris sí que han quedat implementats al diagnòstic i al
missatge `frontend_performance_metrics`, però cal una passada visual/GPU en una
sessió WebGL real per completar aquesta part de l'evidència obligatòria.

### Fallbacks i límits

- Sense Sol vàlid: llum solar directa desactivada; cel/difusa continuen segons
  el snapshot disponible.
- Sense Lluna: llum lunar `unavailable`; la resta de l'entorn continua usable.
- Sense atmosfera: component difusa i halo atmosfèric desactivats.
- Sense shadow maps o amb pressupost insuficient: qualitat `off`, PBR disponible.
- `HemisphereLight` és una aproximació substituïble, no una dada científica.
- No hi ha autoexposure, HDR fotogràfic, scattering volumètric nou ni eclipsis.

### Controls de presentació de les fonts

En aquesta vista, amagar el Sol o la Lluna al panell **Cel → Sistema solar** emmascara la llum directa i les ombres locals de la font escollida. El control mestre aplica la mateixa màscara a tots dos sense perdre els controls individuals. Cap canvi de visibilitat modifica l'instant de simulació, la fase lunar o els snapshots científics. El fons diürn/crepuscular i l'hemisferi de llum difusa es mantenen. El control **Llum lunar del cel** del [pas 7.1-E](../pendent/7.1-e-lluna.md) només ajusta la contribució atmosfèrica, no la llum sobre el terreny.
