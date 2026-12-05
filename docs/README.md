# Pla de millores de TerraLab3D

> **Darrera integració a `main` (`5c23454`) — [Pas 19.1, apilat fotogràfic i realisme instrumental](tasques/completat/pas19.1-apilat-fotografic.md) (`completat per ajust d'abast`).** Incorpora apilat V3, revelat sense doble gamma, PSF Moffat `β=1.8`, colorimetria empírica Gaia DR3 (`terralab.gaia-teff-srgb.v2`) i con profund vectoritzat. Conserva l'estat `parcial` del [Pas 5.1](tasques/pendent/pas5.1-cataleg-estellar-simbad.md) i reprèn el punt general a la [Subfita 7.1-D](tasques/pendent/7.1-d-zenit-sqm.md).

Aquest és el punt d'entrada i la font de veritat del progrés. L'estat es basa en comportament observable, proves i evidències del repositori; l'existència d'un paquet, contracte o renderer buit no equival a una funcionalitat implementada.

Consulta també les [normes d'arquitectura i execució](normes-arquitectura.md) i l'[inventari funcional verificat](inventari-funcional.md).

L'[ajust d'Orió del Pas 19.1](evidencies/pas19.1/orio/README.md) corregeix el vel gris del revelat i la compressió independent dels canals RGB. Comparació real a Firefox/Chromium, resposta lineal preservada i contorns NGC independents. Abast confirmat: estrelles i fons, sense nebulositat detallada; el pas continua parcial.

La [revisió del color estel·lar](evidencies/pas19.1/color/README.md) substitueix la paleta manual BP−RP i el mostreig de tres longituds d'ona B−V per un continu espectral XYZ/sRGB coherent. El camp d'Orió té majoritàriament índexs observats càlids; no es neutralitzen artificialment. El calibratge d'un sensor real i la qualitat fotomètrica completa continuen pendents.

La [millora del realisme estel·lar](evidencies/pas19.1/realisme-estellar/README.md) substitueix els discs plans per PSF física Moffat (β=1.8 en fotografia V3 amb sostre `capSens`, β=2.5 en visual/ull nu), difracció subtil coherent amb l'instrument, revelat `asinh` sense doble gamma ni dependència del zoom, composició HDR lineal, anti-inflament al zoom, colorimetria empírica `BP−RP → Teff` (`terralab.gaia-teff-srgb.v2`), límit visual telescòpic real, clamp suau dels extrems B−V de SIMBAD i con profund vectoritzat sense artefacte circular en gran angular. El [Pas 19.1](tasques/completat/pas19.1-apilat-fotografic.md) queda `completat per ajust d'abast` i trasllada les comprovacions d'homologació absoluta al [Pas 38](tasques/pendent/pas38-homologacio-final.md).

## Punt de represa

> **Base vigent:** `main` (`5c23454`) integra tant `integration/navegacio-simbad` (`3eb3d93`, [evidències](evidencies/integracio-navegacio-simbad/README.md)) com el [Pas 19.1](tasques/completat/pas19.1-apilat-fotografic.md).

> **Punt de represa general: [Subfita 7.1-D — SQM zenital i Bortle de referència](tasques/pendent/7.1-d-zenit-sqm.md).** La [subfita 7.1-C](tasques/completat/7.1-c-dispersio.md) ha verificat la dispersió artificial de punt fix (pendent calibratge zenital). La pròxima tasca executable de la seqüència general és la Subfita 7.1-D per calibrar la dispersió contra mesures SQM zenitals i establir el Bortle de referència. El [Pas 24](tasques/pendent/pas24-cataleg-recursos-descarregues.md) continua parcial.

> **Itinerari de claror lunar:** la [Subfita 7.1-E](tasques/pendent/7.1-e-lluna.md) defineix un primer lliurament a ull nu amb fons i contrast estel·lar compartits, amb [aurèola local](evidencies/pas7.1-e/validacio-aureola.md) i cua ampla. Claror activada per defecte a `moon_glow` (**Cel → Atmosfera Visual → Llum lunar del cel**) i composició atmosfèrica compartida del disc a ull nu. La llum direccional i les [ombres locals del relleu](evidencies/pas8/ombres-dem-llum-lunar.md) són independents d’aquest control. No es modifica el punt de represa general.

> **Fita transversal oberta — [Pas 5.1, catàleg estel·lar SIMBAD](tasques/pendent/pas5.1-cataleg-estellar-simbad.md) (`parcial`):** selector SIMBAD/Gaia/Combinat integrat a `main`; resten obertes l'homologació astromètrica/fotomètrica ampliada (`V > 8`, deu constel·lacions pendents, dobletes) i la revisió de drets individuals de redistribució comercial. [Arrencada i evidències](evidencies/pas5.1/README.md).

La instrucció **«continua amb el pla de millores»** és suficient: Codex ha de començar en aquest README, seguir el punter anterior i executar només el primer pas que encara no compleixi el seu criteri de sortida.

> **Itinerari d'usabilitat del pas 31:** començar pel [Pas 22.1](tasques/pendent/pas22.1-motor-visibilitat.md) per compartir el càlcul existent; continuar amb el [Pas 31.1](tasques/pendent/pas31.1-consulta-espacial-visibilitat.md) per consultar el catàleg, i després amb el [Pas 31](tasques/pendent/pas31-millor-nit-planificador.md). Aquest és el punt de represa d'aquest itinerari, no un tancament ni un canvi d'estat de la subfita 7.1-D.

> **Branca `best_today` (passos 31–36):** resums plegables i finestra compartida **Explora el cel**: rànquing OpenNGC cercable, efemèrides precalculades amb seguiment conjunt i cens solar/lunar mundial amb circumstàncies locals SPICE. Continuen oberts el planificador, l'escena completa de miniatures i l'homologació amb DEM real i tots els nuclis. [Proves de descoberta](evidencies/pas33/validacio-cercador.md). No modifica el punt de represa general de `main`.

> **Prioritat d’efemèrides a `best_today`: [Pas 36.2](tasques/pendent/pas36.2-transits-solars-ocultacions.md).** Trànsits davant del Sol i ocultacions lunars disponibles; resta l’homologació ampliada amb relleu real. El trànsit pel meridià (pas 36.1) és independent i no és un prerequisit.

## Protocol perquè Codex continuï el pla

1. Llegir aquest README i les [normes d'arquitectura](normes-arquitectura.md).
2. Obrir el document assenyalat a **Punt de represa** i verificar de nou l'estat del codi; el repositori actual preval sobre la descripció.
3. Implementar la vertical funcional completa en l'ordre de les caselles de “Tasques” i tancar després les de “Treball pendent”, ampliant el codi existent indicat i respectant dependències i fora d'abast.
4. Executar les proves del pas i les regressions afectades; recollir les evidències exigides i escriure al document els resultats reproduïbles.
5. Actualitzar caselles i estat. `parcial` només és vàlid si hi ha una part observable connectada; un esquelet continua `pendent`.
6. Quan totes les caselles i el criteri de sortida estiguin verificats, canviar l'estat a `completat`, moure el mateix document de `pendent/` a `completat/`, actualitzar les dues taules i avançar **Punt de represa** al número següent.
7. No començar un pas posterior per esquivar un criteri de sortida ni incorporar una [idea per madurar](tasques/idees-per-madurar/README.md) a la seqüència sense tancar abans les seves decisions obertes.

Estats admesos:

- `completat`: vertical executable amb criteri de sortida i evidències verificats.
- `parcial`: hi ha comportament observable reutilitzable, però falta part del resultat funcional.
- `pendent`: només hi ha especificació, contractes, esquelets o cap implementació útil.
- `per madurar`: la idea encara té decisions funcionals o tècniques obertes i queda fora de l'ordre executable.

## Passos completats

| Pas | Capacitat | Estat |
|---:|---|---|
| 1 | [Entorn 3D executable, càmera 360° i bridge Python ↔ Three.js](tasques/completat/pas1.md) | `completat` |
| 1.1 | [Identitat visual i captures de l’escena](tasques/completat/pas1.1-identitat-visual-captures.md) | `completat` a `best_today` |
| 2 | [Ubicació geogràfica de l'observador i orientació local](tasques/completat/pas2.md) | `completat` |
| 3 | [Rellotge de simulació, temps sideral i moviment visible](tasques/completat/pas3.md) | `completat` |
| 3.5 | [Càmera translacional, mode caminar i mode avió](tasques/completat/pas3.5.md) | `completat` |
| 4 | [Grid celeste, brúixola, etiquetes i HUD](tasques/completat/pas4.md) | `completat` |
| 5 | [Camp estel·lar Gaia real, fallback i buffers persistents](tasques/completat/pas5.md) | `completat` |
| 6 | [Picking estel·lar precís](tasques/completat/pas6.md) | `completat` |
| 7 | [Cel, atmosfera, contaminació lumínica i Bortle](tasques/completat/pas7.md) | `completat` |
| 7.1-A | [Font OpenGeoHub/VIIRS i preprocés](tasques/completat/7.1-a-font-viirs.md) | `completat` |
| 7.1-B | [Camp emissiu georeferenciat](tasques/completat/7.1-b-emissio.md) | `completat` |
| 7.1-C | [Dispersió artificial atmosfèrica de punt fix](tasques/completat/7.1-c-dispersio.md) | `completat` |
| 7.4 | [Estimació VIIRS i contrast estel·lar amb ajust XOCL](tasques/completat/estimacio-viirs-contrast-estel-lar.md) | `completat` |
| 8 | [Sol, Lluna i planetes amb posicions i aparença reals](tasques/completat/pas8.md) | `completat` |
| 8.5 | [Superfície lunar LRO/LOLA, orientació i libració](tasques/completat/pas8.5.md) | `completat` |
| 8.6 | [Planetes, anells i satèl·lits naturals](tasques/completat/pas8.6.md) | `completat` |
| 8.7 | [Il·luminació física de l'escena](tasques/completat/pas8.7.md) | `completat` |
| 9 | [Eclipsis, ocultacions, separacions i trajectòries](tasques/completat/pas9.md) | `completat` |
| 10 | [Via Làctia i pols galàctica Planck](tasques/completat/pas10.md) | `completat` |
| 11 | [Cel profund NGC/IC](tasques/completat/pas11.md) | `completat` |
| 12 | [Cerca astronòmica, focus i seguiment](tasques/completat/pas12.md) | `completat` |
| 13 | [Picking real, hover, selecció i inspecció](tasques/completat/pas13.md) | `completat` |
| 14 | [Traces circumpolars i exposició temporal](tasques/completat/pas14.md) | `completat` |
| 15 | [Elevació real, perfil d'horitzó i oclusió](tasques/completat/pas15.md) | `completat` |
| 16 | [Terreny 3D retingut, tiles, LOD i picking](tasques/completat/pas16.md) | `completat` |
| 17 | [Superfície categòrica, estils i refinament visual](tasques/completat/pas17-superficie-progressiva.md) | `completat per ajust d'abast` |
| 19 | [Modes d'observació: ull nu, càmera fotogràfica i telescopi/Scope](tasques/completat/pas19-modes-optics.md) | `completat` |
| 19.1 | [Apilat fotogràfic i realisme instrumental](tasques/completat/pas19.1-apilat-fotografic.md) | `completat per ajust d'abast` |
| 21 | [Eines de mesura esfèrica](tasques/completat/pas21-eines-mesura.md) | `completat` |
| 22 | [Trajectòries i visibilitat sobre l'horitzó real](tasques/completat/pas22-trajectories-visibilitat.md) | `completat` |
| 22.5 | [Normalització de la documentació viva](tasques/completat/pas22.5-normalitzacio-documental.md) | `completat` |
| 23 | [Constel·lacions IAU, traçat de referència i documents d'usuari](tasques/completat/pas23-constellacions.md) | `completat` |

La numeració decimal és històrica; els passos 1–16 i els seus subpassos no es renumeren.

Els números 18 i 20 queden reservats com a traça històrica: meteorologia s'ha retirat de l'ordre executable i ara és un [dossier per madurar](tasques/idees-per-madurar/meteorologia.md); l'antic Pas 20 (simulació fotogràfica) ha estat absorbit pel Pas 19 (modes d'observació instrumental). La resta de passos conserven la numeració existent.

## Passos pendents

| Pas | Capacitat | Estat | Dependències |
|---:|---|---|---|
| 5.1 | [Catàleg estel·lar SIMBAD](tasques/pendent/pas5.1-cataleg-estellar-simbad.md) | `parcial` | 5, 6, 7, 7.4, 12, 13, 19, 23 |
| 7.1 | [Nova vertical científica de llum nocturna](tasques/pendent/7.1.md) | `parcial` | Pas 7, font VIIRS 2024 |
| 7.1-D | [SQM zenital i Bortle de referència](tasques/pendent/7.1-d-zenit-sqm.md) | `pendent` | 7.1-C i calibratge |
| 7.1-E | [Claror lunar dispersada](tasques/pendent/7.1-e-lluna.md) | `pendent` (prototip parcial) | Contracte de composició |
| 7.1-F | [Integració de punt fix](tasques/pendent/7.1-f-integracio.md) | `pendent` | 7.1-C, D i E |
| 7.2 | [Continuïtat en navegació 3D](tasques/pendent/7.2.md) | `pendent` | 7.1-C/F |
| 7.3 | [Llums nocturns terrestres procedimentals](tasques/pendent/7.3.md) | `suspès` | 7.1-B; vectorització geogràfica |
| 22.1 | [Motor compartit de franges de visibilitat](tasques/pendent/pas22.1-motor-visibilitat.md) | `pendent` (funcionalment parcial) | 22 |
| 24 | [Catàleg de recursos i descàrregues persistents](tasques/pendent/pas24-cataleg-recursos-descarregues.md) | `parcial` | 8.6, 12 |
| 25 | [Gestor de capes Cel/Terra](tasques/pendent/pas25-gestor-capes.md) | `pendent` | 24 |
| 26 | [Vista de recursos del Sistema Solar](tasques/pendent/pas26-recursos-sistema-solar.md) | `parcial` | 24, 25 |
| 27 | [Carta de recursos d'espai profund](tasques/pendent/pas27-recursos-espai-profund.md) | `parcial` | 10, 11, 24, 25 |
| 28 | [Descobriment de DEM multiproveïdor](tasques/pendent/pas28-dem-multiproveidor.md) | `parcial` | 16, 24, 25 |
| 29 | [Superfície semàntica, TLST i refinament](tasques/pendent/pas29-superficie-semantica.md) | `parcial` | 17, 24, 25 |
| 30 | [Plate solving i comparador foto/simulació](tasques/pendent/pas30-plate-solving.md) | `pendent` | 5, 11, 19 |
| 31 | [“El millor d'aquesta nit” i planificador](tasques/pendent/pas31-millor-nit-planificador.md) | `pendent` (panell inicial observable a `best_today`) | 5.1, 22, 23, 31.1 |
| 31.1 | [Consulta espacial d'objectes visibles](tasques/pendent/pas31.1-consulta-espacial-visibilitat.md) | `pendent` (funcionalment parcial) | 22.1 |
| 32 | [Motor general d'efemèrides](tasques/pendent/pas32-motor-efemerides.md) | `parcial` | 9, 22 |
| 33 | [Cercador d'objectes i efemèrides](tasques/pendent/pas33-cercador-objectes-efemerides.md) | `parcial` | 31, 32 |
| 34 | [Miniatures i animacions d'efemèrides](tasques/pendent/pas34-previsualitzacions-efemerides.md) | `parcial` | 32, 33 |
| 35 | [Pestanya d'eclipsis](tasques/pendent/pas35-pestanya-eclipsis.md) | `parcial` · resum local amb relleu; DEM real pendent | 9, 22, 33, 34 opcional |
| 36 | [Esdeveniments propis de planetes i Lluna](tasques/pendent/pas36-esdeveniments-objectes.md) | `parcial` | 32, 33 |
| 36.1 | [Trànsits pel meridià de Lluna i planetes](tasques/pendent/pas36.1-transits-meridia.md) | `pendent` (dia i nit) | 22, 32, 33 |
| 36.2 | [Trànsits davant del Sol i ocultacions lunars](tasques/pendent/pas36.2-transits-solars-ocultacions.md) | `pendent` (vertical observable) | 22, 32, 33 |
| 37 | [Nomenclàtor GeoNames empaquetat](tasques/pendent/pas37-geonames-empaquetat.md) | `pendent` | 19, 29 |
| 38 | [Homologació final, recuperació i rendiment](tasques/pendent/pas38-homologacio-final.md) | `pendent` | 1–17, 19–37 |

## Millora transversal VIIRS

La [subfita 7.4 d'estimació VIIRS i contrast estel·lar](tasques/completat/estimacio-viirs-contrast-estel-lar.md) deriva Bortle i magnitud límit de la brillantor zenital amb un ajust inicial a la XOCL 2024. La [validació i comparació en Chrome](evidencies/pas7.4/xocl-2024/README.md) inclouen Barcelona, Torroja i Amitges. La validació científica independent es vincula a la [subfita 7.1-D](tasques/pendent/7.1-d-zenit-sqm.md).

## Idees per madurar

Els catorze dossiers exclosos de la seqüència executable, la seva decisió pendent, condició de maduresa i relació amb el backlog són a l'[índex d'idees per madurar](tasques/idees-per-madurar/README.md). El seu estat és `per madurar`.

## Mapa històric de la consolidació

La taula registra la destinació actual de cadascun dels vuit pendents històrics i els vint-i-cinc dossiers madurs del brainstorming. Els números de “pendent” i “novetat” són els identificadors anteriors a la fusió; ja no són ordre executable.

| Destinació | Fonts absorbides | Decisió de fusió |
|---:|---|---|
| 17 | pendent 17 + novetat 37 | Superfície categòrica i refinament visual sobre els tiles ja completats; l'ortofoto queda descartada. |
| — | pendent 18 (còpia local provisional 30) | Meteorologia surt de l'ordre executable i es conserva com a [dossier per madurar](tasques/idees-per-madurar/meteorologia.md). |
| 19 | pendent 19 + antic pas 20 + novetats 25, 26 | Modes d'observació instrumental, enquadrament, geometria òptica, HUD, Gaia i previsualització fotogràfica integrada. |
| — | antic pas 20 | Reservat com a traça històrica; absorbit pel Pas 19. |
| 21 | pendent 21 | Mesures esfèriques editables. |
| 22 | novetat 28 | Trajectòries comunes i visibilitat contra l'horitzó real. |
| 23 | pendent 22 + novetat 29 | Constel·lacions oficials, observables, editables i persistents. |
| 24 | part de pendent 23 + novetat 42 | Catàleg i treballs de descàrrega. |
| 25 | resta de pendent 23 + novetat 39 | Capes, AOI, disponibilitat, visibilitat i preferències. |
| 26 | novetat 40 | Recursos del Sistema Solar. |
| 27 | novetat 41 | Recursos d'espai profund. |
| 28 | novetat 43 | DEM multiproveïdor. |
| 29 | novetats 44 + 45 + 46 | Superfície semàntica, TLST i refinament. |
| 30 | novetat 27 | Plate solving. |
| 31 | novetats 30 + 31 | Recomanacions i planificador com una experiència única. |
| 32 | novetat 32 | Motor general d'efemèrides. |
| 33 | novetat 33 | Cercador multipestanya. |
| 34 | novetat 34 | Previsualitzacions generades pel renderer. |
| 35 | novetat 35 | Pestanya d'eclipsis. |
| 36 | novetat 36 | Esdeveniments propis per cos. |
| 37 | novetats 47 + 48 + 49 | Assentaments, cims i dades base empaquetades. |
| 38 | pendent 24 + novetat 38 | Homologació i transicions llargues interactives; el vol físic queda immadur. |

## Procedència i criteri del brainstorming

La pluja d'idees va aportar 25 propostes prou tancades per fusionar amb el pla i 12 dossiers amb preguntes obertes. Amb la reclassificació de meteorologia i la proposta de visió adaptativa hi ha 14 dossiers per madurar. Aquesta consolidació conserva decisions funcionals, elimina repeticions i instruccions de “crear des de zero”, i les vincula al codi real disponible. TerraLab és només oracle de comportament al [commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d); TerraLab3D no en depèn en execució.

## Evidències i dades de referència

- [`manifests/`](manifests/) conté manifests reproduïbles de recursos científics.
- [`reference-scenarios/`](reference-scenarios/) conté escenaris i captures de comparació visual.
- [Navegació, relleu i cel](evidencies/navegacio-cel/README.md) recull les proves de vol, il·luminació i catàleg Gaia.
