# Subfita 7.4 — Estimació VIIRS i contrast estel·lar

> **Estat:** pendent. **Estat funcional:** parcial. **Origen:** estudi documental del 2026-11-22. **Abast vigent:** consulta espacial VIIRS relativa, degradació del mode automàtic i contrast estel·lar integrats. Calibratge independent i homologació científica pendents. L'identificador 7.4 dona traçabilitat a la millora transversal i no altera el punt de represa.
>
> **Dossier científic/arquitectònic obligatori:** [Estudi VIIRS i contrast estel·lar](../../estudis/contaminacio-luminica-viirs.md).

## Descripció funcional

Des de la ubicació de l'observador, el mode automàtic estima el fons nocturn al zenit emprant **només dades geogràfiques VIIRS** (amb efecte de les fonts veïnes) i mostra Bortle equivalent estimat, magnitud límit visual estimada, procedència, qualitat i incertesa. Les estrelles s'atenuen contínuament per contrast i massa d'aire; el relleu continua ocultant objectes i el picking manté paritat amb el shader.

La classificació Bortle és ordinal; un decimal és **índex interpolat aproximat**, no una observació exacta. Els modes manuals segueixen disponibles. Si no existeixen dades o calibratge, l'aplicació **no** comunica un Bortle automàtic fictici.

## Fonts a consultar

- [Estudi VIIRS](../../estudis/contaminacio-luminica-viirs.md). Consultat íntegrament.
- [OpenGeoHub, v0.4](https://zenodo.org/records/17294744) i [EOG Annual VNL](https://eogdata.mines.edu/products/vnl/). Fitxer OpenGeoHub verificat localment. EOG V2.1/2020 queda fora del runtime d'aquesta vertical.
- [Gaia DR3, taules 5.9 i 5.10](https://gea.esac.esa.int/archive/documentation/GDR3/Data_processing/chap_cu5pho/cu5pho_sec_photSystem/cu5pho_ssec_photRelations.html). Consultades per determinar la transformació i el seu domini.

## Objectiu

Obtenir un resultat geogràfic traçable amb VIIRS i aplicar només contrast calibrat. Quan la font o el calibratge no ho permeten, retornar un estat explícit i preservar la simulació manual.

## Dependències

**Depèn de:** [font 7.1-A](../completat/7.1-a-font-viirs.md) i [camp emissiu 7.1-B](../completat/7.1-b-emissio.md). Els passos existents següents defineixen els contractes que es reutilitzen:

- [Pas 7](../completat/pas7.md): aprofitar llindars, extinció i modes existents; **no** reobrir les caselles històriques.
- [Pas 15](../completat/pas15.md): perfil d'horitzó; [Pas 19](../completat/pas19-modes-optics.md): preservar modes òptics.
- [Pas 24](pas24-cataleg-recursos-descarregues.md): recursos/versionat, instal·lació, integritat, lectura local i sense descàrregues implícites.

**En depenen:** cap pas en l'ordre vigent.

La millora s'ha executat per petició expressa. El calibratge comparteix condicionants amb la [Subfita 7.1-D](7.1-d-zenit-sqm.md).

## Codi existent a reutilitzar

El [Pas 25](pas25-gestor-capes.md) només intervindria si s'exposés el recurs com a capa gestionada. El [Pas 38](pas38-homologacio-final.md) pot incloure les regressions VIIRS quan s'homologui la integració.

| Estratègia | Element |
|---|---|
| REUSE | LightPollutionMode, SkyEnvironmentComposer, SkyVisibilityState, controls manuals, massa d'aire Kasten–Young, StarFieldRenderer/picking i recursos Gaia persistents. |
| ADAPT | LightPollutionEstimate canònic (ara duplicat), notificacions de procedència/qualitat, calibratge Bortle/visual, gestió del fallback, coherència Gaia G versus visual V. |
| NEW | Adaptador real a raster VIIRS validat i estimador zenital amb influència espacial calibrada. |
| DISCARD | Conversió directa radiància de píxel→Bortle com a model científic; dades fictícies o shader que defineixi per si mateix la ciència. |
| DEFER | Cúpules d'skyglow angular, biblioteca C/C++, meteorologia/espectre complet i nous controls instrumentals. |

## Flux tècnic

El gestor del Pas 24 resol exclusivament la variant `opengeohub-2024` en estat `READY`. L'estimador comprova la font i els manifests 7.1-A/B, consulta el píxel d'origen i integra la suma d'emissió positiva per àrea de les cel·les de factor 32. La consulta usa distàncies geodèsiques WGS84 i un nucli adimensional `(1−(d/180 km)²)²/(1+(d/30 km)²)` per sota de 180 km. La selecció de paràmetres és exploratòria. L'índex té unitat relativa del derivat multiplicada per m². El valor zero vàlid i una cel·la absent tenen estats diferents. La cobertura descriu l'àrea ponderada de les cel·les mostrejades. La cobertura lliure de núvols `cf_cvg` és una mètrica separada.

El camp direccional experimental 7.1-C es demana des del diagnòstic «Només artificial». El selector «Automàtic (estimat)» publica l'estat zenital i utilitza el mateix contracte que els modes manuals.

El compositor conserva el fallback visual etiquetat i publica valors automàtics nuls si falta calibratge. El llindar operatiu V queda reservat per a estimacions calibrades. El catàleg conserva G i porta una columna addicional amb V aproximada on la fotometria disponible ho permet. S'avalua `V = G − (−0,02704 + 0,01424·x − 0,2156·x² + 0,01426·x³)` amb `x = BP−RP`, `−0,5 < x < 5` i `G < 13` segons Gaia DR3 (dispersió del fit 0,03017 mag). La magnitud de catàleg serveix d'aproximació explícita fora del domini. Un color absent es conserva com a tal i el fallback de color de render queda separat.

## Errors, cancel·lació i recursos

Cada petició des d'un canvi d'emplaçament o del mode automàtic invalida la publicació anterior. Un únic treballador consulta la font fora del bucle i agrupa canvis consecutius. L'operació raster ja iniciada pot acabar, i el coordinador en descarta el resultat si queda obsolet. La memòria cau de fins a 64 posicions exactes es reinicia amb els canvis de font o manifest. El zoom, la rotació i el rellotge no demanen una estimació. La UI distingeix recurs absent, en preparació o invàlid, cel·la NoData, fora de cobertura i falta de calibratge.

## Tasques

- [ ] Verificar l'estat i la llicència precisa del recurs EOG VNL V2.1/2020; validar URL, integritat, checksum, format, CRS, capa average_masked i mètriques de cobertura. Documentar si s'actualitza a una altra versió.
- [x] Connectar la disponibilitat del Pas 24 al port d'estimació. La màscara i NoData del producte 2024 governen la validesa de píxel. Cap zero vàlid s'interpreta com a mesura de cel fosc.
- [ ] Acabar l'avaluació de l'índex espacial contra el píxel únic. S'ha comparat el comportament i la sensibilitat del prototip amb dades reals. Falta justificar radi i resolució amb validació independent.
- [ ] Calibrar les transformacions d'índex→llum zenital→magnitud límit amb observacions SQM/CCD/visual independents i separar la mostra per àrees geogràfiques. Abans de presentar resultats numèrics, publicar versió, biaix, error i incertesa del model.
- [x] Preservar Bortle/magnitud manuals i explicitar l'escenari sense contaminació, la indisponibilitat i l'absència de calibratge.
- [x] Unificar DTO i connectar Python, WebSocket i el cel amb consulta serialitzada per ubicació.
- [x] Implementar la relació G→V de Gaia DR3 i conservar el color absent fins a l'aplicació del fallback visual.
- [ ] Validar la massa d'aire a h=0° i el tram h<0° en Python, GLSL i TypeScript, sense confondre extinció amb oclusió DEM.
- [x] Eliminar el factor Bortle redundant de la Via Làctia. Les marques NGC són overlays de catàleg i conserven la seva atenuació de crepuscle.
- [x] Mostrar procedència i causes en català. Consultar només instal·lacions locals preparades pel gestor.
- [ ] Fer tests numèrics, unitats/NoData, regressions visuals Bortle 1/4/7/9, paritat shader/picking i proves de rendiment P50/P95.
- [ ] Actualitzar documentació funcional, manifests i evidències només després de demostrar-ne l'execució real.

## Criteri de sortida

Canviar d'emplaçament genera una estimació geogràfica VIIRS científicament traçable o un estat d'indisponibilitat verídic. La magnitud límit i el contrast es transmeten en deltes petits, sense retransmetre Gaia ni recalcular per gir de càmera. L'extinció creix en direcció a l'horitzó; el picking i la imatge concorden. Publicar dades de calibratge, errors, versions i evidències reproductibles.

La degradació es pot verificar contra el TIFF real. L'acceptació científica requereix una referència independent i un model amb errors i incertesa publicats.

## Proves i evidències obligatòries

- [x] Fitxer local 2024 llegit i verificat amb MD5/SHA-256. Contrast entre dos llocs amb píxel local zero, costa, latitud alta, NoData i antimeridià.
- [x] Proves de nucli espacial, V aproximada, massa d'aire, cancel·lació i Bortle manuals.
- [x] Execució real a Chrome des de l'entrypoint. Es verifica el mode automàtic, els casos de cobertura, els controls manuals i el catàleg retingut. [Acta de verificació](../../evidencies/pas7.4/verificacio-viirs-contrast.md)
- [ ] Validació independent per regions, règim urbà/rural i mesures controlades SQM/CCD/visual.
- [ ] Homologació visual i pressupostos de rendiment end-to-end sobre una predicció calibrada.

## Fora d'abast

No desenvolupar ni generar cúpules, no incorporar un segon dataset de contaminació, no introduir plugins natius ni dispersió espectral durant aquesta vertical. La futura biblioteca C/C++ substituirà la implementació interna de l'estimador, no el contracte de visibilitat que consumeix Three.js.

## Instrucció per a Codex

Manteniu els modes visuals i el resultat no calibrat mentre es resolen les dades de validació. Documenteu les observacions i el domini de validesa abans d'activar les sortides numèriques.

## Treball pendent

- [ ] Obtenir una mostra compatible georeferenciada amb banda, qualitat, data i controls de Lluna, crepuscle, núvols i instrument, i una mostra de NELM de referència. Cal separar regions de calibratge i prova i fixar criteris d'acceptació.
- [ ] Justificar radi i resolució amb convergència i validar el model zenital amb error i incertesa fora de mostra. L'OpenGeoHub 2024 local continua en unitats relatives i no s'ha verificat un `cf_cvg` equivalent per a aquest derivat.
- [ ] Si s'incorpora la variant EOG VNL V2.1/2020, verificar-ne abans el fitxer, la llicència exacta, la integritat i la cobertura. El camí actual utilitza OpenGeoHub 2024 amb les comprovacions de la subfita 7.1-A.
