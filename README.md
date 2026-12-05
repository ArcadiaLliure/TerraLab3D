# TerraLab3D

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-fondo-oscuro.svg">
  <img src="assets/brand/logo-fondo-claro.svg" alt="Logotip de TerraLab3D" width="320">
</picture>

TerraLab3D és una aplicació d’exploració astronòmica i geogràfica que permet observar el cel des de qualsevol punt del planeta dins d’un entorn tridimensional format pel cel, l’horitzó i el territori real que envolta l’observador.

L’usuari pot situar-se en unes coordenades concretes, escollir una data i una hora i explorar com es veurien el firmament, el relleu, els astres i les condicions d’observació des d’aquell lloc.

## Estat i pla de millores

> **Font de veritat del progrés:** [pla de millores executable de TerraLab3D](docs/README.md).

La llista funcional d'aquest README descriu la visió del producte. Que una capacitat hi aparegui no certifica que estigui implementada: l'estat verificable (`completat`, `parcial`, `pendent` o `per madurar`), el següent treball i les evidències viuen al pla enllaçat.

## Funcionalitats

### Observació des de qualsevol ubicació

TerraLab3D permet:

* establir la latitud i la longitud de l’observador;
* considerar l’altitud real del terreny;
* afegir una alçada addicional sobre el sòl;
* canviar d’ubicació i reconstruir l’escena corresponent;
* consultar el cel i l’horitzó des de qualsevol zona coberta per les dades disponibles;
* mantenir separades la posició geogràfica i l’altura efectiva de l’observador.

### Control de la data i l’hora

L’escena es pot consultar en temps real o en qualsevol altre moment.

L’usuari pot:

* activar el seguiment de l’hora actual;
* seleccionar manualment una hora del dia;
* avançar o retrocedir dies;
* escollir una data mitjançant un calendari;
* observar els canvis del cel al llarg de la nit;
* comparar l’hora local amb l’hora universal;
* veure com varien la posició dels astres i les condicions d’il·luminació amb el pas del temps.

### Cel astronòmic

TerraLab3D representa el firmament visible des de la ubicació i el moment seleccionats.

La representació pot incloure:

* estrelles;
* noms i informació dels astres;
* estrelles visibles a ull nu;
* estrelles febles accessibles amb instruments;
* objectes de cel profund;
* galàxies;
* nebuloses;
* cúmuls estel·lars;
* la Via Làctia;
* concentracions de pols interestel·lar;
* constel·lacions;
* objectes astronòmics cercables pel seu nom.

La quantitat d’estrelles visibles s’adapta a les condicions d’observació i als paràmetres seleccionats per l’usuari.

A `integration/navegacio-simbad`, **Cel → Camp estel·lar** permet triar **SIMBAD**, **Gaia** o **Combinat**, amb **Baixar** dins de les files SIMBAD i Gaia del desplegable. L'arrencada selecciona Combinat si tots dos catàlegs locals són vàlids, o l'únic disponible. La combinació reconcilia les identitats i l'astrometria. Baixar obre el gestor també quan el catàleg ja és instal·lat: magnitud màxima configurable (Johnson V per SIMBAD, G per Gaia), ampliació per lots, pausa i represa. Gaia permet verificar la biblioteca i eliminar la instal·lació activa amb confirmació. La biblioteca local auditada conté 43.701.261 registres Gaia fins a G=15 i 40.811 registres SIMBAD fins a V ≤ 8. El camp carrega les fonts locals segons el camp observat i la visibilitat, sense un tall fix de magnitud 8. [Ús i límits](docs/MANUAL.md) · [Gestió i profunditat verificades](docs/evidencies/pas5.1/biblioteca-profunditat/README.md).

La representació a ull nu corregeix la desaparició de punts febles en gran angular: PSF mostrejable, flux de Pogson separat de la detecció i intensitat aplicada en RGB lineal. Les nou classes Bortle i els controls tenen comprovacions de framebuffer i picking. [Comparativa i mesures](docs/evidencies/pas5.1/fotometria-bortle/README.md).

### Sistema solar

L’aplicació mostra la posició aparent dels principals objectes del sistema solar:

* el Sol;
* la Lluna amb superfície i libració físiques;
* Mercuri, Venus, Mart, Júpiter, Saturn, Urà i Neptú texturitzats i orientats;
* Plutó amb representació genèrica honesta quan no hi ha textura local;
* els anells A/B/C i la divisió de Cassini, alineats amb l’equador real de Saturn;
* el catàleg versionat dels 461 satèl·lits naturals planetaris coneguts a
  2026-07-09, amb posicions SPK per als 459 que disposen de kernel oficial;
* òrbites planetocèntriques mostrejades directament dels SPK.

Les seves posicions s’actualitzen segons la ubicació, la data i l’hora seleccionades.
Els recursos científics i les textures es resolen des de la biblioteca indicada
per `data_location.json`; no es dupliquen dins del repositori.

### Recomanacions i efemèrides

Al panell **Cel**, **El millor d'aquesta nit** mostra cinc recomanacions segons l'observador. **Més…** obre **Explora el cel**, amb el rànquing cercable, les efemèrides i els eclipsis. «M45» i «Plèiades» resolen el cúmul Melotte 22 del catàleg OpenNGC, no la nebulosa de Maia (NGC 1432). Les targetes d'efemèrides salten a l'instant i ressalten els participants resolubles. La banda del planificador encara no està disponible. Vegeu el [manual d'observació](docs/MANUAL.md) i l'[inventari funcional](docs/inventari-funcional.md).

### Eclipsis i trajectòries aparents

TerraLab3D calcula amb SPICE la geometria topocèntrica dels eclipsis solars,
l'ombra terrestre dels eclipsis lunars, contactes refinats, separacions i
ocultacions sol·licitades. La classificació solar és local per observador i no
depèn de llindars d'obscuració. Les trajectòries aparents al cel són recursos
versionats diferents de les òrbites planetocèntriques SPK. Prop de la totalitat,
el limbe LRO/LOLA governa les Perles de Baily i l'anell de diamant; la corona
procedural queda marcada explícitament com a aproximada.

La trajectòria de l'objecte seleccionat també es pot comparar amb el perfil
d'horitzó real. El panell permet escollir interval, resolució i horitzó real o
astronòmic, i diferencia el tram visible, l'ocult pel relleu, el situat sota
0° i els buits de dades. Els marcadors de sortida i posta provenen de
creuaments temporals refinats; moure el temps dins l'interval només desplaça el
marcador actiu i no repeteix el càlcul.

### Horitzó i relleu

TerraLab3D calcula l’horitzó real que envolta l’observador.

Això permet:

* representar el relleu en totes les direccions;
* identificar muntanyes, valls i obstacles geogràfics;
* comprovar quines zones del cel queden ocultes pel terreny;
* observar la silueta real de l’horitzó;
* modificar la distància de territori considerada;
* ajustar el nivell de precisió del perfil de l’horitzó;
* comparar el cel astronòmic amb el paisatge real de la ubicació.

### Representació tridimensional del territori

El territori es mostra com una superfície tridimensional contínua al voltant de l’observador.

L’usuari pot:

* activar o ocultar la topografia;
* activar o ocultar la superfície del territori;
* explorar el paisatge des de diferents orientacions;
* apropar-se o allunyar-se;
* modificar la direcció i l’elevació de la mirada;
* observar simultàniament el cel i el relleu;
* controlar fins a quina distància es representa el territori.

### Superfície terrestre

El relleu es pot recobrir amb diferents tipus d’informació visual:

* cobertura del sòl;
* classificació del territori;
* masses d’aigua;
* zones urbanes;
* boscos;
* cultius;
* terreny natural;
* altres categories geogràfiques disponibles.

L’usuari pot canviar entre la paleta base del relleu i una representació categòrica del territori.

També pot escollir entre:

* una visualització fidel als colors originals;
* una visualització més viva i contrastada.

### Gestió de capes

TerraLab3D permet activar, desactivar i combinar les diferents capes de l’escena.

Entre les capes disponibles hi pot haver:

* estrelles;
* objectes de cel profund;
* Via Làctia;
* pols interestel·lar;
* sistema solar;
* contaminació lumínica;
* horitzó;
* topografia;
* superfície terrestre.

El gestor de capes permet:

* veure quines capes estan disponibles;
* escollir les fonts utilitzades;
* afegir dades pròpies;
* descarregar recursos;
* enllaçar recursos existents;
* establir prioritats entre fonts;
* comprovar si una font cobreix la ubicació seleccionada;
* canviar de font sense alterar la resta de l’escena.

### Contaminació lumínica

L’aplicació simula l’impacte de la contaminació lumínica sobre el cel visible.

L’usuari pot treballar amb:

* estimació automàtica segons la ubicació;
* selecció manual de la classe de cel;
* límit manual de magnitud estel·lar;
* desactivació completa de l’efecte.

La contaminació lumínica modifica:

* la quantitat d’estrelles visibles;
* el contrast del cel;
* la visibilitat de la Via Làctia;
* la visibilitat dels objectes de cel profund;
* l’aspecte general del firmament.

### Simulació visual

L’aplicació permet ajustar l’aspecte de les estrelles i del cel.

L’usuari pot modificar:

* la mida aparent de les estrelles;
* la intensitat de les puntes de difracció;
* l’ús de colors estel·lars més purs;
* el límit de magnitud;
* el nivell de contaminació lumínica;
* la quantitat d’elements visibles;
* la combinació de capes astronòmiques.

### Mode telescopi i càmera

TerraLab3D inclou un mode d’observació instrumental que delimita el camp visible d’un telescopi o d’una càmera.

L’usuari pot configurar:

* la distància focal;
* l’obertura de l’instrument;
* la relació focal;
* l’ocular;
* el tipus d’instrument;
* una càmera de sensor APS-C;
* una càmera de format complet;
* la sensibilitat ISO;
* el temps d’exposició;
* un camp de visió circular;
* un camp de visió rectangular;
* la relació d’aspecte;
* la velocitat de moviment.

Aquest mode permet simular l’enquadrament aproximat d’un objecte abans d’una observació o sessió d’astrofotografia.

La previsualització nocturna de càmera i telescopi fotogràfic ofereix una presa o la mitjana immediata de **N captures de t segons**, amb integració total i **Revelat automàtic** opcional, inicialment desactivat. N redueix el soroll, conserva el fons mitjà i no recupera subpreses saturades. Exposició i obertura determinen els fotons; ISO modifica el guany i la saturació del conversor de referència. **Seguiment** mou l'objectiu per coordenades celestes i compensa la rotació; el zoom conserva l'ancoratge. Un clic selecciona sense moure'l i el doble clic centra. Les renovacions conserven el recurs anterior fins que el nou està complet. El fons fotogràfic utilitza el derivat difús ESO amb escala relativa declarada; NASA i Planck es reserven a la vista visual. El detector no està calibrat per a una càmera comercial. [Controls, proves i límits oberts del Pas 19.1](docs/evidencies/pas19.1/README.md).

El revelat retira el pedestal conegut del fons i estira la luminància amb una corba RGB comuna, conservant els colors mentre són representables. La [comparació fixa d'Orió](docs/evidencies/pas19.1/orio/README.md) verifica més contrast de fons a igual senyal del detector; els contorns NGC es dibuixen després del revelat. Les imatges detallades de nebuloses continuen fora d'aquest ajust.

Cada connexió conserva el seu con profund, revisió, cancel·lació i picking. Dues vistes amb direccions diferents no se substitueixen el camp. Temps, catàleg i configuració instrumental continuen compartits; obrir una pestanya rep el mode vigent. Després d'aquesta actualització del bridge al **protocol 3**, recarrega les pestanyes amb **Ctrl+F5**.

### Navegació per coordenades astronòmiques

L’usuari pot introduir coordenades d’ascensió recta i declinació per dirigir la vista cap a una regió concreta del cel.

També pot:

* consultar les coordenades del centre de la vista;
* centrar un objecte astronòmic;
* seguir una posició celeste;
* ajustar manualment l’enquadrament;
* moure’s pel firmament a diferents velocitats.

### Cerca d’objectes

TerraLab3D permet cercar objectes astronòmics pel seu nom.

La cerca pot incloure:

* estrelles amb nom propi;
* objectes de cel profund;
* objectes catalogats;
* planetes;
* altres elements disponibles a l’escena.

Quan se selecciona un resultat, l’aplicació orienta la vista cap a la seva posició.

### Traços circumpolars

L’aplicació pot representar el moviment aparent de les estrelles al voltant del pol celeste.

Aquesta funció permet:

* iniciar una simulació circumpolar;
* alinear la vista amb el pol celeste corresponent;
* observar la trajectòria aparent de les estrelles;
* estudiar el moviment del firmament durant la nit;
* previsualitzar composicions de fotografia de traços estel·lars.

### Mesures sobre el cel

TerraLab3D incorpora eines per mesurar regions i separacions angulars.

Les eines disponibles inclouen:

* regle;
* quadrat;
* rectangle;
* cercle.

Aquestes eines permeten:

* mesurar la separació entre objectes;
* delimitar una zona del cel;
* comparar camps de visió;
* estimar l’enquadrament d’una observació;
* conservar diverses mesures sobre l’escena;
* eliminar les mesures quan ja no siguin necessàries.

### Creació de constel·lacions personalitzades

L’usuari pot dibuixar les seves pròpies figures sobre el firmament.

TerraLab3D permet:

* crear una constel·lació nova;
* posar-li un nom;
* seleccionar estrelles;
* unir estrelles mitjançant segments;
* crear diversos grups independents;
* mostrar o ocultar les figures;
* modificar una constel·lació existent;
* canviar-ne el nom;
* eliminar elements seleccionats;
* eliminar totes les constel·lacions personalitzades.

### Exploració integrada del cel i la Terra

La finalitat principal de TerraLab3D és permetre que l’usuari estudiï conjuntament:

* què hi ha al cel;
* on apareixerà cada objecte;
* quan serà visible;
* a quina altura es trobarà;
* en quina direcció s’haurà de mirar;
* si el relleu n’impedirà la visió;
* quina contaminació lumínica hi haurà;
* quines condicions meteorològiques poden afectar l’observació;
* quin enquadrament oferirà un telescopi o una càmera.

## Usos principals

TerraLab3D està orientat a:

* planificació d’observacions astronòmiques;
* preparació de sessions d’astrofotografia;
* estudi de l’horitzó d’una ubicació;
* cerca d’emplaçaments d’observació;
* simulació de camps de visió;
* identificació d’objectes celestes;
* estudi del moviment aparent del firmament;
* comparació de dates, hores i ubicacions;
* anàlisi de la contaminació lumínica;
* exploració educativa del cel i del territori;
* creació de representacions astronòmiques personalitzades.

## Estat del projecte

TerraLab3D es troba en desenvolupament actiu.

La branca `integration/navegacio-simbad` reuneix el selector i les descàrregues SIMBAD amb la navegació i el terreny per tessel·les. [Versió executable, orígens preservats i comprovacions conjuntes](docs/evidencies/integracio-navegacio-simbad/README.md). La integració no modifica `main` ni certifica els criteris científics encara oberts del Pas 5.1.

L’objectiu és reunir en una mateixa escena interactiva el territori, l’horitzó, el cel astronòmic i les condicions reals d’observació, mantenint una correspondència funcional amb TerraLab i ampliant-ne l’experiència d’exploració tridimensional.

## Crèdits i Llicències

**Identitat visual TerraLab3D · © 2026 Manel González Pérez.** Consulta el [kit de marca](assets/brand/README.md) per descarregar-ne les variants. L’avís es limita a la marca i no modifica les condicions del codi, de les dependències ni de les dades.

* **Sèries fotogràfiques i Canon EOS 90D.** Model de mitjana i SNR contrastat amb [Siril](https://siril.org/tutorials/signal-to-noise/). El revelat pren com a referència l'[asinh per luminància i la combinació RGB blend documentades per Siril](https://siril.readthedocs.io/en/stable/processing/stretching.html); el punt de negre i la intensitat automàtica són decisions de presentació de TerraLab3D. Geometria del preset 90D segons les [especificacions de Canon](https://support.canon.ca/article/1031111); l'electrònica continua sent un detector de referència del projecte, sense calibratge comercial.

* **CDS/SIMBAD**. This research has made use of the SIMBAD database, operated at CDS, Strasbourg, France. TerraLab3D selecciona estrelles amb Johnson V publicada i magnitud màxima configurable, conservant referències de les mesures. Es pot utilitzar com a catàleg únic o reconciliat amb Gaia. La base està disponible sota ODbL 1.0. La redistribució comercial dels continguts individuals continua pendent de verificació. La fitxa del gestor permet obtenir les dades directament del CDS. [SIMBAD](https://simbad.cfa.harvard.edu/simbad/) · [Wenger et al. (2000), A&AS 143, 9–22](https://doi.org/10.1051/aas:2000332) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) · [Condicions del CDS](https://cds.unistra.fr/legals/) · [Regenerador de la selecció](tools/generate_simbad_star_catalog.py).
* **Fotometria i color**. La conversió de G a V utilitza la calibració publicada de Gaia DR3. Johnson B−V usa l'aproximació de [Ballesteros (2012)](https://arxiv.org/abs/1201.1809); BP−RP usa un ajust propi d'un continu de Planck a les [bandes i punts zero Gaia EDR3](https://www.cosmos.esa.int/web/gaia/edr3-passbands), ESA/Gaia/DPAC, P. Montegriffo, F. De Angeli, M. Bellazzini, E. Pancino, C. Cacciari, D. W. Evans i equip CU5/PhotPipe, [Riello et al. (2021), A&A649 A3](https://doi.org/10.1051/0004-6361/202039587). Són temperatures de color de representació, sense corregir l'enrogiment ni inferir Teff. XYZ segueix l'ajust CIE de [Wyman, Sloan i Shirley (2013)](https://jcgt.org/published/0002/02/01/), eq.4; sRGB/D65 segueix [W3C CSS Color](https://www.w3.org/TR/css-color-4/#color-conversion-code). L'oracle independent usa la taula CIE del programa de [John Walker, Colour Rendering of Spectra](https://www.fourmilab.ch/documents/specrend/), en domini públic. Les mesures originals conserven procedència; no es distribueixen les bandes Gaia ni els espectres consultats. [Validació i límits](docs/evidencies/pas19.1/color/README.md) · [Gaia DR3, relacions fotomètriques](https://gea.esac.esa.int/archive/documentation/GDR3/Data_processing/chap_cu5pho/cu5pho_sec_photSystem/cu5pho_ssec_photRelations.html).
* **Exposició fotogràfica de referència**. Punt zero V segons [ESO/NOAO, Integration Time Calculator](https://www.eso.org/~amicol/VO/spectral/noao/ITChelpAstroSource.html) i relació senyal/soroll segons [ESO, Optical Instrument Exposure Time Calculator](https://www.eso.org/observing/etc/doc/helpfors.html). L'amplada rectangular de 88 nm i els paràmetres del detector són hipòtesis explícites del model; no són una calibració d'una càmera comercial.
* **Perfil òptic estel·lar de referència.** La família de superposicions gaussianes es contextualitza a [Trujillo et al. (2001), MNRAS 321, 269–276, §2](https://adsabs.harvard.edu/pdf/2001MNRAS.321..269T). Els pesos 99%/0,75%/0,25% i amplades σ/3σ/24σ són hipòtesis de presentació de TerraLab3D, no valors extrets de l'article ni un calibratge Canon. El flux es reparteix abans del retall del sensor.
* **Resposta estel·lar de pantalla i Bortle**. La relació de flux segueix l'escala de Pogson; la referència de contrast a ull nu es caracteritza a partir de l'oracle TerraLab fixat. La interpolació Bortle del projecte és aproximada, no una calibració personal de l'observador. [Flux i magnitud, SDSS](https://www.sdss4.org/dr16/algorithms/magnitudes/) · [John E. Bortle (2001), Sky & Telescope](https://www.skyandtelescope.org/wp-content/uploads/BortleDarkSkyScale.pdf) · [Oracle TerraLab, referència de contrast](https://github.com/ArcadiaLliure/TerraLab/blob/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d/TerraLab/render/stars_renderer.py#L1715) · [Three.js, gestió del color](https://threejs.org/manual/pages/color-management.html).
* **Composició fotogràfica i saturació**. Passada lineal amb recursos persistents segons [Three.js, RenderTarget](https://threejs.org/docs/pages/RenderTarget.html). La distinció entre saturació del detector i del guany s'ha contrastat amb [STScI, CCD Operation and Feasibility Considerations](https://hst-docs.stsci.edu/stisihb/chapter-7-feasibility-and-detector-performance/7-3-ccd-operation-and-feasibility-considerations). La corba de pantalla i l'halo individual són aproximacions de presentació del projecte; no reprodueixen un detector Hubble ni una òptica comercial calibrada.
* **IAU Catalog of Star Names**. Noms adoptats pel Working Group on Star Names de la IAU, edició 2022-04-04, utilitzats en la nomenclatura i els controls independents d’astrometria. [IAU-CSN](https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

* **Textures dels planetes del Sistema Solar**: Les textures utilitzades per als planetes estan basades en dades d'elevació i imatges públiques de la NASA (misions MESSENGER, Viking, Cassini i Telescopi Espacial Hubble) ajustades per [Solar System Scope](https://www.solarsystemscope.com/textures/). Distribudes sota la llicència **Creative Commons Attribution 4.0 International (CC BY 4.0)**.

> **Nota sobre les dades i recursos següents**: TerraLab3D no inclou ni redistribueix directament els conjunts de dades pesants ni els catàlegs al repositori del projecte. L'aplicació els descarrega a petició directament des dels servidors i enllaços originals de cada proveïdor científic oficial.

* **Via Làctia (Fons galàctic)**: Mapa de fons d'Ernie Wright, [NASA/Goddard Space Flight Center — Scientific Visualization Studio, Deep Star Maps 2020 (SVS 4851)](https://svs.gsfc.nasa.gov/4851/). El producte `milkyway_2020` omet les fonts brillants Hipparcos/Tycho, però conserva les febles; és una visualització de catàlegs, no una fotografia de nebuloses ni un mapa sense estrelles. No s'utilitza com a fons radiomètric de càmera.
* **Via Làctia fotogràfica difusa**: [ESO/S. Brunier, panorama `eso0932a`](https://www.eso.org/public/images/eso0932a/), versió pública de 6000 × 3000 píxels, [CC BY 4.0](https://www.eso.org/public/outreach/copyright/). TerraLab3D en prepara un derivat modificat: conversió ICC, retirada morfològica de pics compactes, suavitzat i normalització relativa. Conserva l'atribució visible i la procedència; no és un mapa de radiància calibrada ni l'original restringit de 800 milions de píxels.
* **Mapa de pols de la Via Làctia**: Dades d'opacitat del model GNILC $\tau_{353}$ de la missió Planck, cortesia de la [Planck Collaboration](https://www.cosmos.esa.int/web/planck) i descarregat des del [Planck Legacy Archive / NASA-IPAC IRSA](https://irsa.ipac.caltech.edu/data/Planck/release_2/all-sky-maps/previews/COM_CompMap_Dust-GNILC-Model-Opacity_2048_R2.01/).
* **Catàleg d'estrelles (Gaia DR3)**: Dades astromètriques i fotomètriques de la missió Gaia de l'Agència Espacial Europea ([ESA / Gaia / DPAC](https://www.cosmos.esa.int/web/gaia)), consultades al mirall TAP de l’Astronomisches Rechen-Institut de Heidelberg. Les ampliacions per lots consulten `gaiadr3.gaia_source_lite` i conserven `source_id`, posició ICRS, G i BP−RP. El propietari gestiona l’autorització comercial de Gaia; aquesta implementació no l'acredita ni redistribueix els catàlegs locals. [ESA Gaia Archive](https://gea.esac.esa.int/archive/) · [ARI Gaia TAP](https://gaia.ari.uni-heidelberg.de/tap) · [Guia del servei ARI](https://gaia.ari.uni-heidelberg.de/tap.html).
* **Catàleg d'objectes de cel profund (NGC/IC)**: Basat en el catàleg [OpenNGC](https://github.com/mattiaverga/OpenNGC) de Mattia Verga, el qual utilitza dades extretes del servei TAP del [German Astrophysical Virtual Observatory (GVO)](https://dc.g-vo.org/tap).
* **Efemèrides i orientació**: kernels oficials [NAIF/JPL](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/) i contrast numèric amb [NASA/JPL Horizons](https://ssd.jpl.nasa.gov/horizons/).
* **Catàleg de satèl·lits naturals**: [JPL Solar System Dynamics](https://ssd.jpl.nasa.gov/sats/discovery.html), snapshot 2026-07-09.
