# Pas 19.1 — Apilat fotogràfic i realisme instrumental

> **Estat:** pendent. **Estat funcional:** parcial. **Origen:** encàrrec aprovat el 2 de desembre de 2026. **Abast vigent:** captura única o sèrie apilada, telescopi fotogràfic, selecció sense moviment i realisme instrumental. Base `3eb3d93`, branca `apilat-fotografic`, directori habitual.

## Descripció funcional

Previsualització immediata de N captures de t segons, integració total calculada i casella de revelat automàtic, inicialment desactivada. El telescopi conserva Visual i incorpora Fotogràfic al focus del tub. Configuracions independents, mateix model de captura. Clic simple selecciona sense moure la càmera; doble clic centra i reancora el seguiment. Estrelles compactes amb halos individuals, soroll estable i Via Làctia difusa fotogràfica, sense atles DSS ni controls d'edició.

## Fonts a consultar

- [Siril, SNR](https://siril.org/tutorials/signal-to-noise/), consultat: mitjana de preses alineades i millora √N.
- [Canon EOS 90D](https://support.canon.ca/article/1031111), consultat: 22,3 × 14,8 mm i 6960 × 4640 píxels; electrònica sense calibratge verificat.
- [ESO/S. Brunier, eso0932a](https://www.eso.org/public/images/eso0932a/) i [condicions](https://www.eso.org/public/outreach/copyright/), consultats: versió pública 6000 × 3000, CC BY 4.0; l'original de 800 milions de píxels no s'hi inclou.
- [Foto aportada](https://nova.astrometry.net/user_images/16883169): JPEG directe, Castell de Lladurs, nit 26–27/07/2024, trípode sense seguiment, 90D, 14 mm, f/2,8, ISO 3200, 20 s. Web amb verificació humana; solució i hora exacta no verificades. Les 9.410 deteccions són una dada aportada, no un recompte de sortida homologat.
- Oracle històric: TerraLab al commit fixat a les [normes](../../normes-arquitectura.md); el model de sèrie aprovat amplia explícitament la presa única V2.

## Objectiu

Millorar la resposta instrumental i l'aspecte fotogràfic preservant identitat, flux, procedència, saturació per presa i arquitectura Python → escena neutral → bridge binari → Three.js persistent.

## Dependències

**Depèn de:** [Pas 19](../completat/pas19-modes-optics.md), [Pas 5.1](pas5.1-cataleg-estellar-simbad.md), [Pas 10](../completat/pas10.md), [Pas 12](../completat/pas12.md).

**En depenen:** [Pas 38](pas38-homologacio-final.md).

## Codi existent a reutilitzar

`ReferenceCameraModel`, `ObservationCoordinator`, `OpticsPanelImpl`, `ObservationModeController`, `CameraImageRenderer`, fotometria compartida punts/traces/picking, gestor galàctic i de recursos. Classificació: ADAPT model, contractes, UI i shader de presentació; NEW sèrie, revelat i derivat difús; REUSE transformacions, catàlegs i lifecycle; DISCARD reancoratge per selecció simple en fotografia. Cap dependència del runtime de l'oracle.

## Flux tècnic

V3 calcula electrons per presa, variància de la mitjana, SNR i saturació abans del revelat. ISO modifica el guany, no els fotons. N=1 equival a presa única; la mitjana no multiplica el fons per N. Cada subpresa sense seguiment conserva la seva traça. Schema d'observació 2, bridge 4, migració a N=1/revelat off. El fons ESO requereix separació determinista de fonts puntuals, verificació de residus i calibratge relatiu declarat abans d'activar-se.

## Errors, cancel·lació i recursos

N enter ≥1, segons positius i integració finita; rebutjar mutacions invàlides sense perdre l'estat vigent. Conservar propietat per connexió, revisions i camp resident durant consultes. Cost independent de N, targets reutilitzats i dispose verificable. Cap nova adquisició SIMBAD/Gaia. Recurs difús absent o no validat: estat explícit, sense certificar-lo ni substituir-lo amb imatges inventades.

## Tasques

- [ ] Caracteritzar recompte consultat/dins sensor/SNR/render i exposició actual amb els dos escenaris.
- [x] Implementar V3, preset 90D, contractes i migració. 35 proves backend superades; geometria 90D verificada, electrònica genèrica declarada.
- [x] Connectar controls de sèrie/revelat i telescopi Visual/Fotogràfic. Formulari i snapshot reals comprovats a Chromium i Firefox.
- [x] Separar selecció simple de centrat doble i preservar seguiment. Prova real de selecció i centrat sobre una estrella de catàleg.
- [x] Validar i lliurar la primera versió executable. Vertical real de controls, fotografia pel tub i selecció/centrat superada a Firefox i Chromium; 35 proves backend. [Registre i captures](../../evidencies/pas19.1/README.md).
- [ ] Integrar soroll estable, saturació, revelat, PSF i zoom continu.
- [ ] Preparar i validar el fons difús ESO amb gestor i atribucions.
- [ ] Homologar navegador, rendiment i memòria; consolidar documents i commits.

## Criteri de sortida

- [x] Càmera i telescopi fotogràfic mostren N, t, N·t i revelat opcional, sense eines d'edició.
- [ ] Més captures redueixen soroll i revelen senyal feble sense multiplicar el fons ni recuperar saturació perduda.
- [ ] Clic simple no mou l'objectiu; doble clic centra. Zoom, renovacions i dues vistes sense desaparicions.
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

Implementació i homologació de les caselles anteriors. Evidències a `docs/evidencies/pas19.1/`.
