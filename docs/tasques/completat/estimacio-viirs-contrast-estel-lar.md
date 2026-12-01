# Subfita 7.4 — Estimació VIIRS i contrast estel·lar

> **Estat:** completat. **Estat funcional:** observable. **Origen:** estudi documental del 2026-11-22. **Abast vigent:** primera estimació empírica de brillantor zenital sobre OpenGeoHub VIIRS 2024 amb les medianes sense Lluna de la XOCL 2024. El punt de represa del pla general és independent.
>
> **Dossier científic/arquitectònic obligatori:** [Estudi VIIRS i contrast estel·lar](../../estudis/contaminacio-luminica-viirs.md).

## Descripció funcional

Des de la ubicació de l'observador, el mode automàtic usa OpenGeoHub VIIRS com a font geogràfica de llum. Mostra la brillantor zenital estimada en mag/arcsec², la classe Bortle equivalent, el límit aproximat en V i la procedència. El panell indica «Ajust inicial XOCL 2024» dins del domini d'interpolació i «Extrapolació heurística · confiança baixa» fora. Les estrelles s'atenuen contínuament per contrast i massa d'aire. El relleu oculta objectes i el picking comparteix l'atenuació i el llindar del shader.

El Bortle equivalent és una classe ordinal aproximada. El càlcul segueix la posició geogràfica durant els desplaçaments, amb peticions agrupades per distància. La Via Làctia en automàtic perd contrast segons el mateix límit visual que reben les estrelles, amb una transició pròpia per a llum difusa. Si les dades no són vàlides o la cobertura és insuficient, el panell n'indica el motiu i el cel mostra la simulació base. Es pot seleccionar Bortle o magnitud manuals, o desactivar la contaminació artificial.

La consulta usa la posició geogràfica de navegació encara que l'elevació DEM continuï pendent. Una reubicació amb canvi d'ancoratge reinicia el desplaçament local abans de calcular el cel al nou lloc. [Prova de reubicació i mode automàtic a Lleida](../../evidencies/navegacio-cel/README.md#navegació-i-canvi-de-nit-a-dia)

## Fonts a consultar

- [Estudi VIIRS](../../estudis/contaminacio-luminica-viirs.md). Consultat íntegrament.
- [OpenGeoHub, v0.4](https://zenodo.org/records/17294744) i [EOG Annual VNL](https://eogdata.mines.edu/products/vnl/). Fitxer OpenGeoHub verificat localment. EOG V2.1/2020 queda fora del runtime d'aquesta vertical.
- [Gaia DR3, taules 5.9 i 5.10](https://gea.esac.esa.int/archive/documentation/GDR3/Data_processing/chap_cu5pho/cu5pho_sec_photSystem/cu5pho_ssec_photRelations.html). Consultades per determinar la transformació i el seu domini.
- [Campanya de qualitat del cel nocturn a Catalunya 2024, taula 2](https://mediambient.gencat.cat/web/.content/home/ambits_dactuacio/atmosfera/contaminacio_luminica/Avaluacio_de_la_qualitat_del_cel_de_nit/campanya-2024.pdf). Consultada per caracteritzar els entorns de Barcelona i Amitges.
- [Campanya XOCL 2023, taula 1](https://mediambient.gencat.cat/web/.content/home/ambits_dactuacio/atmosfera/contaminacio_luminica/Avaluacio_de_la_qualitat_del_cel_de_nit/campanya-2023.pdf). Consultada per les coordenades de les estacions.
- [Unihedron, conversió SQM a magnitud límit](https://www.unihedron.com/projects/darksky/NELM2BCalc.html) i [criteris originals de Bortle](https://skyandtelescope.org/astronomy-resources/light-pollution-and-astronomy-the-bortle-dark-sky-scale/). Consultats per a la derivació visual.

## Objectiu

Fer visible l'efecte de la llum artificial en el cel simulat quan es canvia d'emplaçament. Ajustar una relació monotònica i reproduïble entre l'índex espacial i la brillantor zenital, i explicitar el suport regional del resultat.

## Dependències

**Depèn de:** [font 7.1-A](../completat/7.1-a-font-viirs.md) i [camp emissiu 7.1-B](../completat/7.1-b-emissio.md). Els passos existents següents defineixen els contractes que es reutilitzen:

- [Pas 7](../completat/pas7.md): aprofitar llindars, extinció i modes existents; **no** reobrir les caselles històriques.
- [Pas 15](../completat/pas15.md): perfil d'horitzó; [Pas 19](../completat/pas19-modes-optics.md): preservar modes òptics.
- [Pas 24](../pendent/pas24-cataleg-recursos-descarregues.md): recursos/versionat, instal·lació, integritat, lectura local i sense descàrregues implícites.

**En depenen:**
- [Pas 5.1](../pendent/pas5.1-cataleg-estellar-simbad.md) cap pas en l'ordre vigent.

## Codi existent a reutilitzar

| Estratègia | Element |
|---|---|
| REUSE | LightPollutionMode, SkyEnvironmentComposer, SkyVisibilityState, controls manuals, massa d'aire Kasten–Young, StarFieldRenderer/picking i recursos Gaia persistents. |
| ADAPT | DTO canònic, qualitat i procedència, fallback, magnitud Gaia G i V aproximada. |
| NEW | Consulta de píxels del camp local verificat i model de potència de brillantor zenital basat en la XOCL. |
| DISCARD | Conversió directa radiància de píxel→Bortle com a model científic; dades fictícies o shader que defineixi per si mateix la ciència. |
| DEFER | Cúpules d'skyglow angular, biblioteca C/C++, meteorologia/espectre complet i nous controls instrumentals. |

## Flux tècnic

El gestor del Pas 24 resol la variant `opengeohub-2024` en estat `READY`. L'estimador comprova la font i els manifests 7.1-A/B, consulta el píxel d'origen i integra l'emissió positiva per àrea a la resolució del TIFF (factor 1). El nucli té suport de 32 km i escala de 750 m amb distàncies WGS84. Un zero vàlid i una cel·la absent tenen estats diferents. La cobertura és la fracció d'àrea ponderada de les cel·les mostrejades.

El camp direccional experimental 7.1-C es demana des del diagnòstic «Només artificial». El selector «Automàtic (estimat)» publica l'estat zenital i utilitza el mateix contracte que els modes manuals.

El model `viirs-zenith-power-v2` ajusta el quocient de luminàncies `r = A·(S/10¹⁰)^p` amb les onze medianes XOCL i calcula `SQM = 22 − 2,5·log10(1+r)`. Els intervals SQM del projecte donen una classe Bortle entera. L'aproximació NELM d'Unihedron dona el límit visual i el fons nocturn ordinari afegeix un terme neutre derivat de `r`. El render i el picking comparteixen la resposta de brillantor dels punts a ull nu, l'extinció i el llindar. [Paràmetres, errors i sensibilitat](../../evidencies/pas7.4/xocl-2024/README.md)

Gaia conserva G i la columna V aproximada del recurs resident. S'avalua `V = G − (−0,02704 + 0,01424·x − 0,2156·x² + 0,01426·x³)` amb `x = BP−RP`, `−0,5 < x < 5` i `G < 13` segons Gaia DR3 (dispersió del fit 0,03017 mag). Fora del domini s'utilitza la magnitud de catàleg. Un color absent es conserva com a tal i el fallback de color de render queda separat.

## Errors, cancel·lació i recursos

Cada petició des d'un canvi d'emplaçament o del mode automàtic invalida la publicació anterior. Un únic treballador consulta la font fora del bucle i agrupa canvis consecutius. El coordinador descarta resultats obsolets i conserva una memòria cau de fins a 64 posicions exactes per font i manifests. La UI distingeix consulta en curs, recurs absent, en preparació o invàlid, cel·la NoData i cobertura insuficient. La consulta requereix el píxel local vàlid, el radi dins dels límits del ràster i una fracció ponderada vàlida del mostreig d'almenys 0,999999.

## Tasques

- [x] Connectar el producte 2024 preparat pel Pas 24 i tractar per separat zero vàlid, NoData i manca de cobertura.
- [x] Ajustar el model zenital amb medianes XOCL, avaluar nuclis amb estacions excloses i conservar Torroja com a referència externa.
- [x] Preservar Bortle/magnitud manuals i explicitar l'escenari sense contaminació, la indisponibilitat i la confiança de l'estimació.
- [x] Unificar DTO i connectar Python, WebSocket i el cel amb consulta serialitzada per ubicació.
- [x] Mostrar el catàleg de reserva només mentre Gaia general és indisponible, amb el picking sincronitzat.
- [x] Implementar la relació G→V de Gaia DR3 i conservar el color absent fins a l'aplicació del fallback visual.
- [x] Validar la massa d'aire al zenit i a l'horitzó. Mantenir el perfil DEM actiu en el render i el picking.
- [x] Eliminar el factor Bortle redundant de la Via Làctia. Les marques NGC són overlays de catàleg i conserven la seva atenuació de crepuscle.
- [x] Mostrar procedència i causes en català. Consultar només instal·lacions locals preparades pel gestor.
- [x] Executar les regressions i capturar els modes automàtic i manual amb hora i càmera fixes.
- [x] Registrar evidències i temps de l'adaptador, i actualitzar manual i inventari.

## Criteri de sortida

Amb VIIRS vàlid, canviar d'emplaçament actualitza l'SQM zenital, Bortle, el límit aproximat i el fons nocturn. Amb hora i càmera fixes, l'escena mostra la gradació Barcelona–Torroja–Amitges amb extinció i horitzó DEM actius. Gaia roman resident. Fora de cobertura, els valors estimats queden buits.

## Proves i evidències obligatòries

- [x] Fitxer local 2024 llegit i verificat amb MD5/SHA-256. Contrast entre dos llocs amb píxel local zero, costa, latitud alta, NoData i antimeridià.
- [x] Proves de nucli espacial, V aproximada, massa d'aire, cancel·lació i Bortle manuals.
- [x] Prova del renderitzador en Chrome. Comparació Barcelona/Torroja/Amitges, Bortle manual 1/4/7/9, extrapolació, fora de cobertura i desactivació amb Gaia retingut. [Captures i mesures WebGL](../../evidencies/pas7.4/xocl-2024/README.md)
- [x] Validació de la font, comparació amb el píxel únic i P50/P95 de consulta. [Acta de la primera integració](../../evidencies/pas7.4/verificacio-viirs-contrast.md)
- [x] Arrencada de la branca amb la biblioteca habitual i una altra instància activa. Verificació del canvi d'ubicació des dels controls de Chrome i del panell a les coordenades de la incidència d'arrencada. [Verificació a Windows](../../evidencies/pas7.4/v1-visual/README.md#verificació-de-larrencada-a-windows)

## Fora d'abast

Cúpules de skyglow, biblioteca nativa, meteorologia, dispersió espectral, una segona capa geogràfica i calibratge científic independent.

## Instrucció per a Codex

Reproduïu l'ajust i la comparació de Chrome quan canviïn la mostra, el producte, el nucli o el contrast. Si es modifica el model, actualitzeu-ne la versió i feu explícit el domini de suport empíric.

## Treball pendent

La [subfita 7.1-D](../pendent/7.1-d-zenit-sqm.md) conserva la validació científica en una mostra independent i les condicions per publicar intervals d'incertesa per punt. La [v1 visual](../../evidencies/pas7.4/v1-visual/README.md) queda com a evidència històrica.
