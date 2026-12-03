# Pas 19.1 — Apilat fotogràfic i realisme instrumental

> **Estat:** pendent. **Estat funcional:** parcial. **Origen:** encàrrec aprovat el 2 de desembre de 2026. **Abast vigent:** captura única o sèrie apilada, telescopi fotogràfic, selecció sense moviment i realisme instrumental. Base `3eb3d93`, branca `apilat-fotografic`, directori habitual.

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

**Depèn de:** [Pas 19](../completat/pas19-modes-optics.md), [Pas 5.1](pas5.1-cataleg-estellar-simbad.md), [Pas 10](../completat/pas10.md), [Pas 11](../completat/pas11.md), [Pas 12](../completat/pas12.md).

**En depenen:** [Pas 38](pas38-homologacio-final.md).

## Codi existent a reutilitzar

`ReferenceCameraModel`, `ObservationCoordinator`, `OpticsPanelImpl`, `ObservationModeController`, `CameraImageRenderer`, fotometria compartida punts/traces/picking, gestor galàctic i de recursos. Classificació: ADAPT model, contractes, UI i shader de presentació; NEW sèrie, revelat i derivat difús; REUSE transformacions, catàlegs i lifecycle; DISCARD reancoratge per selecció simple en fotografia. Cap dependència del runtime de l'oracle.

## Flux tècnic

V3 calcula electrons per presa, variància de la mitjana, SNR i saturació abans del revelat. ISO modifica el guany, no els fotons. N=1 equival a presa única; la mitjana no multiplica el fons per N. Cada subpresa sense seguiment conserva la seva traça. Schema d'observació 2, bridge 4, migració a N=1/revelat off. El fons ESO requereix separació determinista de fonts puntuals, verificació de residus i calibratge relatiu declarat abans d'activar-se.

Implementació vigent: pou de 50.000 e⁻, guany ISO/100 i límit efectiu `min(pou,pou/guany)` per subpresa. La PSF visual V3 reparteix el mateix flux entre el nucli gaussià, una ala interior (1,50% a 3,0σ), una aurèola exterior Moffat β=1.8 (0,80% a 14,0σ) preservada en la convolució CSS, i espícules de difracció subtils coherents amb l'òptica (4 braços a 45° en telescopi, 6 en càmera) limitades al sostre real de sensor `capSens = saturationCss / q²`. En ull nu i telescopi visual s'aplica PSF física amb aurèola Moffat β=2.5, quadratura Gauss-Legendre 3×3 en submostreig, composició HDR lineal amb espatlla C1 `knee=0,85`, escala logarítmica de Pogson, anti-inflament al zoom (`[0,72, 1,20]`) i límit visual telescòpic calculat per obertura i pupil·la. La colorimetria Gaia empra calibratge empíric monòton `BP−RP → Teff` (`terralab.gaia-teff-srgb.v2`, PCHIP Fritsch–Carlson). El revelat `asinh` converteix `asinh` display-referred a espai lineal mitjançant `srgbToLinear` sobre `sensorSingleNoise` (sense doble gamma ni dependència del zoom). La consulta profunda vectoritzada en NumPy retira el recurs anterior en ampliar >1,35× per evitar artefactes circulars en gran angular. [Evidències de realisme estel·lar](../../evidencies/pas19.1/realisme-estellar/README.md).

Els contorns NGC són anotacions en una passada posterior a la composició fotogràfica, amb amplada constant en CSS i sense halo emissiu. Exposició, ISO, apilat i revelat no els processen. Es conserva la geometria angular, el filtre d'horitzó, les etiquetes i el picking. [Plèiades, comparació abans/després i proves de píxels](../../evidencies/pas19.1/pleiades/README.md).

En fotografia V3, la cromaticitat RGB es normalitza a luminància lineal unitària abans d'aplicar el flux V i el perfil òptic. Això retira la pèrdua cromàtica que no formava part del model del detector. El banc vigent inclou colors blancs, blaus i vermells; no s'aplica aquesta revisió a la resposta a ull nu ni al model històric V2.

El revelat V3 resta el nivell de fons conegut, sense afegir un pedestal de tres sigma, i aplica l'asinh a la luminància lineal. Multiplica els tres canals pel mateix factor mentre el resultat és representable; en sortir de gamut combina aquesta resposta amb l'asinh per canal. Conserva el soroll residual, el mateix estirament a igual subpresa i el retall per saturació. Si el fons mateix ha saturat, es presenta el valor retallat i no se'n simula una recuperació. [Calibratge relatiu d'Orió, toleràncies i comparació](../../evidencies/pas19.1/orio/README.md). L'usuari ha confirmat que aquesta fita abasta només estrelles i fons, sense nebulositat detallada de M42/Running Man.

El derivat local ESO `eso0932a-diffuse-v3` converteix el perfil ICC a sRGB, retira pics amb obertura morfològica de 21 píxels, suavitza σ=10 píxels i redueix a 3000×1500. Resolució estructural aproximada 1,4°, sense posicions puntuals noves. El percentil 99,5 es normalitza i es representa amb una referència **assumida** V=20 mag/arcsec²; no és fotometria ESO mesurada. El mapa no aporta encara la variació espacial del fons al càlcul SNR ni a totes les covariàncies de soroll. No es declara homologada la correspondència fotogràfica absoluta.

## Errors, cancel·lació i recursos

N enter ≥1, segons positius i integració finita; rebutjar mutacions invàlides sense perdre l'estat vigent. Conservar propietat per connexió, revisions i camp resident durant consultes. Cost independent de N, targets reutilitzats i dispose verificable. Cap nova adquisició SIMBAD/Gaia. Recurs difús absent o no validat: estat explícit, sense certificar-lo ni substituir-lo amb imatges inventades.

## Tasques

- [ ] Caracteritzar recompte consultat/dins sensor/SNR/render i exposició actual amb els dos escenaris.
- [x] Implementar V3, preset 90D, contractes i migració. 35 proves backend superades; geometria 90D verificada, electrònica genèrica declarada.
- [x] Connectar controls de sèrie/revelat i telescopi Visual/Fotogràfic. Formulari i snapshot reals comprovats a Chromium i Firefox.
- [x] Separar selecció simple de centrat doble i preservar seguiment. Prova real de selecció i centrat sobre una estrella de catàleg.
- [x] Validar i lliurar la primera versió executable. Vertical real de controls, fotografia pel tub i selecció/centrat superada a Firefox i Chromium; 35 proves backend. [Registre i captures](../../evidencies/pas19.1/README.md).
- [x] Integrar soroll estable, saturació, revelat, PSF i zoom continu. Banc GPU de PSF puntual i recorreguts reals verificats; homologació ampliada de traces i fons espacial encara pendent, detallada al final.
- [x] Corregir el vel gris i el rentat cromàtic del revelat al camp d'Orió: 80 casos de composició per motor, càmera/telescopi, DPR 1/2, comparació real amb el mateix camp i resposta lineal preservada. Nebulositat detallada exclosa per confirmació del propietari.
- [x] Revisar la cromaticitat d'entrada: [model espectral i oracle independent](../../evidencies/pas19.1/color/README.md), bandes separades i estimació explícita. El color de sensor comercial i la fiabilitat de cada mesura continuen pendents; no es blanquegen fonts amb índex observat càlid.
- [x] Millorar el realisme visual estel·lar en tots els modes: PSF Moffat β=2.5, difracció òptica subtil, HDR lineal, anti-inflament al zoom, profunditat visual telescòpica i clamp suau dels extrems B−V ([comparativa Abans/Després](../../evidencies/pas19.1/realisme-estellar/README.md)).
- [ ] Preparar i validar el fons difús ESO amb gestor i atribucions.
- [ ] Homologar navegador, rendiment i memòria; consolidar documents i commits.

## Criteri de sortida

- [x] Càmera i telescopi fotogràfic mostren N, t, N·t i revelat opcional, sense eines d'edició.
- [x] Més captures redueixen soroll i revelen senyal feble sense multiplicar el fons ni recuperar saturació perduda. Verificat al model i al framebuffer del banc; calibratge fotogràfic absolut obert.
- [x] Clic simple no mou l'objectiu; doble clic centra. Zoom, renovacions i dues vistes sense desaparicions. Recorreguts Chromium/Firefox i propietat/reconnexió superats.
- [ ] Via Làctia amb estructura difusa, procedència i límits de resolució explícits, sense fonts duplicades.
- [ ] Evidències, manual i atribucions vigents; cap fusió a main.

## Proves i evidències obligatòries

- [ ] N=1, √N, lectura per presa, 1×120 vs 6×20, passos ISO/obertura/exposició i saturació; tolerància de senyal/variància 5% contra referència NumPy.
- [ ] GPU DPR 1/2, colors, traces, clipping i picking; deriva ≤0,5 px i zero buidatges en recorreguts homologats.
- [ ] Navegador Firefox/Chromium: interacció, canvis de mode, reconnexió i dos camps.
- [ ] Escenaris 250 mm/f4/ISO100/120s i 90D 14 mm/f2,8/ISO3200/20s sense seguiment, contrastats amb les condicions disponibles.
- [ ] Memòria independent de N, absència d'assignacions GPU per frame i benchmark comparable amb la base.
- [ ] Validació documental i enllaços; errors previs separats dels nous.

## Fora d'abast

Atles DSS, base de dades comercial de càmeres, editor fotogràfic, sessió d'acumulació en temps real, calibratge electrònic 90D no mesurat i certificació global dels pendents del Pas 5.1.

## Instrucció per a Codex

Executar les fites en ordre, primer versió executable, després fons difús i homologació. Actualitzar caselles només amb resultats verificats. Conservar el punt general 7.1-D i el Pas 5.1 parcial. Totes les atribucions al README principal. No crear worktrees ni fusionar a main.

## Treball pendent

Fites funcionals verificades: [controls, integrals GPU, soroll, fons i continuïtat](../../evidencies/pas19.1/README.md). Codi i recurs gestionat disponibles; les caselles generals de realisme es conserven obertes pels criteris següents:

- Comparació del mateix camp de Lladurs: hora i solució astromètrica no verificades; detector/electrònica i JPEG sense calibratge mesurat. El recompte de render elegible no és un detector sobre la imatge ni garanteix contrast perceptible.
- Afegir la variació espacial del fons difús a l'SNR i al picking; homologar la radiància i els residus compactes del panorama real. La fixture comprova conservació de núvol ampli i retirada de pics, no prova que tot residu del panorama sigui no estel·lar.
- Quadratura GPU de traces saturades, superposició de diverses PSF al mateix píxel de sensor i respostes de color; la prova vigent de l'1,41% cobreix perfils puntuals amb ales a DPR 1/2.
- Benchmark de regressió de tota l'aplicació contra la base amb el mateix camp. El banc aïllat verifica memòria i cost constant respecte a N; no certifica el rendiment de lectura Gaia, observat lent en gran angular.

No moure el document a `completat/` amb aquests criteris oberts. Es manté 7.1-D com a punt general preservat i 5.1 parcial.
