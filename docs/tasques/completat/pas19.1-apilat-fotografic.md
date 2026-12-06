# Pas 19.1 — Apilat fotogràfic i realisme instrumental

> **Estat:** completat per ajust d'abast. **Estat funcional:** observable. **Origen:** encàrrec aprovat el 2 de desembre de 2026. **Abast vigent:** captura única o sèrie apilada V3, telescopi fotogràfic, selecció sense moviment, fons difús ESO, colorimetria empírica Gaia DR3 i realisme estel·lar Moffat integrats a main (5c23454).

## Descripció funcional

Previsualització immediata de N captures de t segons, integració total calculada i casella de revelat automàtic, inicialment desactivada. El telescopi conserva Visual i incorpora Fotogràfic al focus del tub. Configuracions independents, mateix model de captura. Clic simple selecciona sense moure la càmera; doble clic centra i reancora el seguiment. Estrelles compactes amb halos individuals, soroll estable i Via Làctia difusa fotogràfica, sense atles DSS ni controls d'edició.

## Fonts a consultar

- [Siril, SNR](https://siril.org/tutorials/signal-to-noise/), consultat: mitjana de preses alineades i millora √N.
- [Siril, estirament d'imatges](https://siril.readthedocs.io/en/stable/processing/stretching.html), consultat el 02/12/2026: asinh per luminància i RGB blend per a colors fora de gamut. L'ajust d'Orió conserva la intensitat d'estirament existent i corregeix el pedestal i la resposta cromàtica.
- [Canon EOS 90D](https://support.canon.ca/article/1031111), consultat: 22,3 × 14,8 mm i 6960 × 4640 píxels; electrònica sense calibratge verificat.
- [ESO/S. Brunier, eso0932a](https://www.eso.org/public/images/eso0932a/) i [condicions](https://www.eso.org/public/outreach/copyright/), consultats: versió pública 6000 × 3000, CC BY 4.0; l'original de 800 milions de píxels no s'hi inclou.
- [Foto aportada](https://nova.astrometry.net/user_images/16883169): JPEG directe, Castell de Lladurs, nit 26–27/07/2024, trípode sense seguiment, 90D, 14 mm, f/2,8, ISO 3200, 20 s. Web amb verificació humana; solució i hora exacta no verificades. Les 9.410 deteccions són una dada aportada, no un recompte de sortida homologat.
- Oracle històric: TerraLab al commit fixat a les [normes](../../normes-arquitectura.md); el model de sèrie aprovat amplia explícitament la presa única V2.

## Objectiu

Millorar la resposta instrumental i l'aspecte fotogràfic preservant identitat, flux, procedència, saturació per presa i arquitectura Python → escena neutral → bridge binari → Three.js persistent.

## Dependències

**Depèn de:** [Pas 19](pas19-modes-optics.md), [Pas 5.1](pas5.1-cataleg-estellar-simbad.md), [Pas 10](pas10.md), [Pas 11](pas11.md), [Pas 12](pas12.md).

**En depenen:**
- [Pas 38](../pendent/pas38-homologacio-final.md)
- [Pas 39 — Anells d’Urà: geometria, fotometria i mode foto](../pendent/pas39-anells-ura.md)

## Codi existent a reutilitzar

`ReferenceCameraModel`, `ObservationCoordinator`, `OpticsPanelImpl`, `ObservationModeController`, `CameraImageRenderer`, fotometria compartida punts/traces/picking, gestor galàctic i de recursos. Classificació: ADAPT model, contractes, UI i shader de presentació; NEW sèrie, revelat i derivat difús; REUSE transformacions, catàlegs i lifecycle; DISCARD reancoratge per selecció simple en fotografia. Cap dependència del runtime de l'oracle.

El disc lunar en foto nocturna respon al detector V3 abans de l’apilat i del revelat; la llum saturada per subpresa no es recupera. El revelat automàtic de disc resolt treballa sobre el senyal lunar després de l’apilat, sense alterar el cel o els planetes. [Detall i exposició lunar](../../evidencies/pas7.1-e/validacio-revelat-disc-lunar.md).

## Flux tècnic

V3 calcula electrons per presa, variància de la mitjana, SNR i saturació abans del revelat. ISO modifica el guany, no els fotons. N=1 equival a presa única; la mitjana no multiplica el fons per N. Cada subpresa sense seguiment conserva la seva traça. Schema d'observació 2, bridge 4, migració a N=1/revelat off. El fons ESO requereix separació determinista de fonts puntuals, verificació de residus i calibratge relatiu declarat abans d'activar-se.

Implementació vigent: pou de 50.000 e⁻, guany ISO/100 i límit efectiu `min(pou,pou/guany)` per subpresa. La PSF visual V3 reparteix el mateix flux entre el nucli gaussià, una ala interior (1,50% a 3,0σ), una aurèola exterior Moffat β=1.8 (0,80% a 14,0σ) preservada en la convolució CSS, i espícules de difracció subtils coherents amb l'òptica (4 braços a 45° en telescopi, 6 en càmera) limitades al sostre real de sensor `capSens = saturationCss / q²`. En ull nu i telescopi visual s'aplica PSF física amb aurèola Moffat β=2.5, quadratura Gauss-Legendre 3×3 en submostreig, composició HDR lineal amb espatlla C1 `knee=0,85`, escala logarítmica de Pogson, anti-inflament al zoom (`[0,72, 1,20]`) i límit visual telescòpic calculat per obertura i pupil·la. La colorimetria Gaia empra calibratge empíric monòton `BP−RP → Teff` (`terralab.gaia-teff-srgb.v2`, PCHIP Fritsch–Carlson). El revelat `asinh` converteix `asinh` display-referred a espai lineal mitjançant `srgbToLinear` sobre `sensorSingleNoise` (sense doble gamma ni dependència del zoom). La consulta profunda vectoritzada en NumPy retira el recurs anterior en ampliar >1,35× per evitar artefactes circulars en gran angular. [Evidències de realisme estel·lar](../../evidencies/pas19.1/realisme-estellar/README.md).

Els contorns NGC són anotacions en una passada posterior a la composició fotogràfica, amb amplada constant en CSS i sense halo emissiu. Exposició, ISO, apilat i revelat no els processen. Es conserva la geometria angular, el filtre d'horitzó, les etiquetes i el picking. [Plèiades, comparació abans/després i proves de píxels](../../evidencies/pas19.1/pleiades/README.md).

En fotografia V3, la cromaticitat RGB es normalitza a luminància lineal unitària abans d'aplicar el flux V i el perfil òptic. Això retira la pèrdua cromàtica que no formava part del model del detector. El banc vigent inclou colors blancs, blaus i vermells; no s'aplica aquesta revisió a la resposta a ull nu ni al model històric V2.

El revelat V3 resta el nivell de fons conegut, sense afegir un pedestal de tres sigma, i aplica l'asinh a la luminància lineal. Multiplica els tres canals pel mateix factor mentre el resultat és representable; en sortir de gamut combina aquesta resposta amb l'asinh per canal. Conserva el soroll residual, el mateix estirament a igual subpresa i el retall per saturació. Si el fons mateix ha saturat, es presenta el valor retallat i no se'n simula una recuperació. [Calibratge relatiu d'Orió, toleràncies i comparació](../../evidencies/pas19.1/orio/README.md).

El derivat local ESO `eso0932a-diffuse-v3` converteix el perfil ICC a sRGB, retira pics amb obertura morfològica de 21 píxels, suavitza σ=10 píxels i redueix a 3000×1500. Resolució estructural aproximada 1,4°, sense posicions puntuals noves nor textura nebular fina de M42 (`[0, 0, 0]` al derivat per l'obertura de 21 píxels). El percentil 99,5 es normalitza i es representa amb una referència **assumida** V=20 mag/arcsec²; no és fotometria ESO mesurada.

## Errors, cancel·lació i recursos

N enter ≥1, segons positius i integració finita; rebutjar mutacions invàlides sense perdre l'estat vigent. Conservar propietat per connexió, revisions i camp resident durant consultes (retirant el con estret quan el radi s'amplia >1,35×). Cost independent de N, targets reutilitzats i dispose verificable. Cap nova adquisició SIMBAD/Gaia. Recurs difús absent o no validat: estat explícit, sense certificar-lo ni substituir-lo amb imatges inventades.

## Tasques

- [x] Caracteritzar recompte consultat/dins sensor/SNR/render i exposició actual amb els dos escenaris ([registre](../../evidencies/pas19.1/README.md#camp-real-i-densitat)).
- [x] Implementar V3, preset 90D, contractes i migració. 35 proves backend superades; geometria 90D verificada, electrònica genèrica declarada.
- [x] Connectar controls de sèrie/revelat i telescopi Visual/Fotogràfic. Formulari i snapshot reals comprovats a Chromium i Firefox.
- [x] Separar selecció simple de centrat doble i preservar seguiment. Prova real de selecció i centrat sobre una estrella de catàleg.
- [x] Validar i lliurar la primera versió executable. Vertical real de controls, fotografia pel tub i selecció/centrat superada a Firefox i Chromium. [Registre i captures](../../evidencies/pas19.1/README.md).
- [x] Integrar soroll estable, saturació, revelat, PSF i zoom continu. Banc GPU de PSF puntual i recorreguts reals verificats.
- [x] Corregir el vel gris i el rentat cromàtic del revelat al camp d'Orió: 80 casos de composició per motor, càmera/telescopi, DPR 1/2, comparació real amb el mateix camp i resposta lineal preservada.
- [x] Revisar la cromaticitat d'entrada i adoptar calibratge empíric monòton `BP−RP → Teff` (`terralab.gaia-teff-srgb.v2`): [model espectral i oracle](../../evidencies/pas19.1/color/README.md), bandes separades, extrems `B−V` acollats a domini i suport `e_bp_rp`.
- [x] Millorar el realisme visual estel·lar en tots els modes: PSF Moffat `β=1.8` en fotografia V3 (`capSens` real), Moffat `β=2.5` en visual/ull nu, revelat sense doble gamma, espícules subtils, composició HDR lineal, anti-inflament al zoom, profunditat visual telescòpica i con profund vectoritzat sense rodona central en gran angular ([evidències](../../evidencies/pas19.1/realisme-estellar/README.md)).
- [x] Preparar i validar el fons difús ESO amb gestor, procés determinista, detecció de corrupció i atribucions visibles al README principal i al HUD (`test_diffuse_sky.py`, `galactic_step10.test.ts`, `diffuse_sky.browser.mjs`).
- [x] Consolidar documents, evidències, manual i integració a `main` (`5c23454`).

## Criteri de sortida

- [x] Càmera i telescopi fotogràfic mostren N, t, N·t i revelat opcional, sense eines d'edició.
- [x] Més captures redueixen soroll i revelen senyal feble sense multiplicar el fons ni recuperar saturació perduda.
- [x] Clic simple no mou l'objectiu; doble clic centra. Zoom, renovacions i dues vistes sense desaparicions ni artefacte circular central en gran angular. Recorreguts Chromium/Firefox i propietat/reconnexió superats.
- [x] Via Làctia difusa relativa ESO verificada amb procedència, atribucions i límits de resolució (~1,4°) declarats, sense fonts duplicades.
- [x] Evidències, manual, inventari i atribucions vigents; pas tancat per ajust d'abast i integrat a `main` (`5c23454`).

## Proves i evidències obligatòries

- [x] N=1, √N, lectura per presa, 1×120 vs 6×20, passos ISO/obertura/exposició i saturació; tolerància de senyal/variància `< 5%` contra referència NumPy ([`test_stacked_camera.py`](../../../backend/tests/test_stacked_camera.py), [`test_stack_physical_reference.py`](../../../backend/tests/test_stack_physical_reference.py)).
- [x] GPU DPR 1/2, colors, PSF Moffat `β=1.8`, mostreig subpíxel 3×3, revelat `asinh`, fotometria Pogson i picking (`stacking_gpu`, `camera_develop`, `point_sampling`, `camera_photometry`, `ngc_overlay`).
- [x] Navegador Firefox/Chromium: interacció, canvis de mode, reconnexió, dues vistes i camp fix d'Orió (123 mm, 24 mm, 730 mm, telescopi i ull nu).
- [x] Escenaris 250 mm/f4/ISO100/120s, 90D 14 mm/f2,8/ISO3200/20s i 123 mm/f1,8/ISO3200/29×30s contrastats amb els límits del detector de referència i catàlegs locals.
- [x] Memòria independent de N, absència d'assignacions GPU per frame i consulta profunda vectoritzada en NumPy (`r=7,5°` en `0,23 s`, `r=25°` en `2,23 s`).
- [x] Validació documental i enllaços superada.

## Fora d'abast

Atles DSS i nebulositat detallada d'alta resolució (M42/IC 434, reservada per a recursos d'espai profund del [Pas 27](../pendent/pas27-recursos-espai-profund.md)), base de dades comercial de càmeres, editor fotogràfic, sessió d'acumulació en temps real, calibratge electrònic/Bayer 90D no mesurat i certificació global dels pendents del Pas 5.1.

Per ajust d'abast aprovat sobre `main` (`5c23454`), les quatre tasques d'homologació absoluta global que excedeixen el detector de referència V3 queden traslladades al [Pas 38 — Homologació final](../pendent/pas38-homologacio-final.md):
- Calibratge absolut d'un detector comercial concret i verificació astromètrica/JPEG de la foto de Lladurs.
- Variació espacial del fons difús ESO dins el càlcul teòric d'SNR i picking.
- Quadratura GPU de traces saturades amb superposició de múltiples PSF al mateix píxel de sensor.
- Benchmark de regressió global complet contra el commit històric amb càrrega de catàleg freda.

## Instrucció per a Codex

Pas completat per ajust d'abast i integrat a `main` (`5c23454`). No reobrir per tasques d'homologació global traslladades al [Pas 38](../pendent/pas38-homologacio-final.md); consultar el [punt de represa vigent](../../README.md) abans d'executar nous passos.

## Treball pendent

Cap dins l'abast tancat d'aquest pas (`completat per ajust d'abast`). Els quatre punts d'homologació absoluta global es conserven explícitament al [Pas 38](../pendent/pas38-homologacio-final.md), mantenint `7.1-D` com a punt de represa general i `Pas 5.1` parcial fins al seu tancament integral.
