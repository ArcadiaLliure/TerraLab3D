# Subfita 7.4 — Estimació VIIRS i contrast estel·lar

> **Estat:** completat. **Estat funcional:** observable. **Origen:** estudi documental del 2026-11-22. **Abast vigent:** simulació visual v1 amb l'índex espacial OpenGeoHub VIIRS 2024 i una estimació heurística de Bortle i magnitud límit. El calibratge científic queda com a millora futura vinculada a 7.1-D. El punt de represa del pla general és independent.
>
> **Dossier científic/arquitectònic obligatori:** [Estudi VIIRS i contrast estel·lar](../../estudis/contaminacio-luminica-viirs.md).

## Descripció funcional

Des de la ubicació de l'observador, el mode automàtic usa **només VIIRS com a font geogràfica de llum**. Mostra el Bortle equivalent estimat, la magnitud límit V aproximada, el producte, l'any i «Model heurístic, no calibrat». Les estrelles s'atenuen contínuament per contrast i massa d'aire. El relleu oculta objectes i el picking comparteix el llindar del shader.

El decimal Bortle és un **índex interpolat aproximat**. Si les dades no són vàlides o la cobertura és insuficient, el panell n'indica el motiu i la simulació base queda identificada com a tal. Es pot seleccionar Bortle o magnitud manuals, o desactivar la contaminació artificial.

## Fonts a consultar

- [Estudi VIIRS](../../estudis/contaminacio-luminica-viirs.md). Consultat íntegrament.
- [OpenGeoHub, v0.4](https://zenodo.org/records/17294744) i [EOG Annual VNL](https://eogdata.mines.edu/products/vnl/). Fitxer OpenGeoHub verificat localment. EOG V2.1/2020 queda fora del runtime d'aquesta vertical.
- [Gaia DR3, taules 5.9 i 5.10](https://gea.esac.esa.int/archive/documentation/GDR3/Data_processing/chap_cu5pho/cu5pho_sec_photSystem/cu5pho_ssec_photRelations.html). Consultades per determinar la transformació i el seu domini.
- [Campanya de qualitat del cel nocturn a Catalunya 2024, taula 2](https://mediambient.gencat.cat/web/.content/home/ambits_dactuacio/atmosfera/contaminacio_luminica/Avaluacio_de_la_qualitat_del_cel_de_nit/campanya-2024.pdf). Consultada per caracteritzar els entorns de Barcelona i Amitges.
- [Facultat de Física de la UB](https://www.ub.edu/futurs/coneix-la-ub/facultat-de-fisica) i [Refugi d'Amitges](https://amitges.com/es/refugio/). Consultats per identificar els emplaçaments.

## Objectiu

Fer visible l'efecte de la llum artificial en el cel simulat quan es canvia d'emplaçament. Aplicar una transformació monotònica, reproduïble i etiquetada com a heurística, i distingir-la d'una futura estimació calibrada.

## Dependències

**Depèn de:** [font 7.1-A](../completat/7.1-a-font-viirs.md) i [camp emissiu 7.1-B](../completat/7.1-b-emissio.md). Els passos existents següents defineixen els contractes que es reutilitzen:

- [Pas 7](../completat/pas7.md): aprofitar llindars, extinció i modes existents; **no** reobrir les caselles històriques.
- [Pas 15](../completat/pas15.md): perfil d'horitzó; [Pas 19](../completat/pas19-modes-optics.md): preservar modes òptics.
- [Pas 24](../pendent/pas24-cataleg-recursos-descarregues.md): recursos/versionat, instal·lació, integritat, lectura local i sense descàrregues implícites.

**En depenen:** cap pas en l'ordre vigent.

## Codi existent a reutilitzar

| Estratègia | Element |
|---|---|
| REUSE | LightPollutionMode, SkyEnvironmentComposer, SkyVisibilityState, controls manuals, massa d'aire Kasten–Young, StarFieldRenderer/picking i recursos Gaia persistents. |
| ADAPT | DTO canònic, qualitat i procedència, fallback, magnitud Gaia G i V aproximada. |
| NEW | Consulta del camp local verificat i transformació logarítmica de l'índex espacial a Bortle. |
| DISCARD | Conversió directa radiància de píxel→Bortle com a model científic; dades fictícies o shader que defineixi per si mateix la ciència. |
| DEFER | Cúpules d'skyglow angular, biblioteca C/C++, meteorologia/espectre complet i nous controls instrumentals. |

## Flux tècnic

El gestor del Pas 24 resol exclusivament la variant `opengeohub-2024` en estat `READY`. L'estimador comprova la font i els manifests 7.1-A/B, consulta el píxel d'origen i integra la suma d'emissió positiva per àrea de les cel·les de factor 32. La consulta usa distàncies geodèsiques WGS84 i un nucli adimensional `(1−(d/180 km)²)²/(1+(d/30 km)²)` per sota de 180 km. La selecció de paràmetres és exploratòria. L'índex té unitat relativa del derivat multiplicada per m². El valor zero vàlid i una cel·la absent tenen estats diferents. La cobertura descriu l'àrea ponderada de les cel·les mostrejades. La cobertura lliure de núvols `cf_cvg` és una mètrica separada.

El camp direccional experimental 7.1-C es demana des del diagnòstic «Només artificial». El selector «Automàtic (estimat)» publica l'estat zenital i utilitza el mateix contracte que els modes manuals.

El model `viirs-spatial-relative-v1/log-bortle-v1` pren dos ancoratges fixos. Els índexs s'han calculat amb el mateix TIFF i els mateixos paràmetres.

| Referència | Coordenades WGS84 del punt de consulta | Índex relatiu S | Bortle assignat |
|---|---|---:|---:|
| Entorn del refugi d'Amitges | 42,5967° N, 0,9846° E | 26.618.909.450,605663 | 3,0 |
| Entorn de la Facultat de Física de la UB | 41,3846° N, 2,1165° E | 390.430.993.959,1157 | 8,5 |

La taula 2 de la campanya XOCL 2024 dona medianes nocturnes sense Lluna de 21,75 i 17,61 mag/arcsec², respectivament. Aquestes mesures justifiquen escollir una referència fosca i una urbana. Assignar 3,0 i 8,5 és una decisió de simulació i els valors assignats són ordinals aproximats.

Per a `S > 0`, es calcula `3 + 5,5 · log10(S / S_Amitges) / log10(S_Barcelona / S_Amitges)` i es limita al rang 1–9. Un zero vàlid mapeja a B1 com a convenció visual. El model reutilitza el límit del Pas 7, `m_lim,V = 7,6 − 0,5·(B−1)`, i la corba de brillantor artificial normalitzada. El compositor envia aquests valors per al shader i el picker. L'SQM estimat i la incertesa fotomètrica romanen nuls.

Gaia conserva G i la columna V aproximada del recurs resident. S'avalua `V = G − (−0,02704 + 0,01424·x − 0,2156·x² + 0,01426·x³)` amb `x = BP−RP`, `−0,5 < x < 5` i `G < 13` segons Gaia DR3 (dispersió del fit 0,03017 mag). Fora del domini s'utilitza la magnitud de catàleg. Un color absent es conserva com a tal i el fallback de color de render queda separat.

## Errors, cancel·lació i recursos

Cada petició des d'un canvi d'emplaçament o del mode automàtic invalida la publicació anterior. Un únic treballador consulta la font fora del bucle i agrupa canvis consecutius. El coordinador descarta resultats obsolets i conserva una memòria cau de fins a 64 posicions exactes per font i manifests. La UI distingeix consulta en curs, recurs absent, en preparació o invàlid, cel·la NoData i cobertura insuficient. La consulta requereix el píxel local vàlid, el radi dins dels límits del ràster i una fracció ponderada vàlida del mostreig d'almenys 0,999999.

## Tasques

- [x] Connectar el producte 2024 preparat pel Pas 24 i tractar per separat zero vàlid, NoData i manca de cobertura.
- [x] Comparar la consulta de píxel únic i la contribució espacial amb el TIFF real. Fixar una escala visual monotònica amb ancoratges reproduïbles.
- [x] Preservar Bortle/magnitud manuals i explicitar l'escenari sense contaminació, la indisponibilitat i l'absència de calibratge.
- [x] Unificar DTO i connectar Python, WebSocket i el cel amb consulta serialitzada per ubicació.
- [x] Implementar la relació G→V de Gaia DR3 i conservar el color absent fins a l'aplicació del fallback visual.
- [x] Validar la massa d'aire al zenit i a l'horitzó. Mantenir el perfil DEM actiu en el render i el picking.
- [x] Eliminar el factor Bortle redundant de la Via Làctia. Les marques NGC són overlays de catàleg i conserven la seva atenuació de crepuscle.
- [x] Mostrar procedència i causes en català. Consultar només instal·lacions locals preparades pel gestor.
- [x] Executar les regressions i capturar els modes automàtic i manual amb hora i càmera fixes.
- [x] Registrar evidències i temps de l'adaptador, i actualitzar manual i inventari.

## Criteri de sortida

Amb VIIRS vàlid, canviar d'emplaçament genera Bortle i magnitud límit aproximats i l'escena els aplica. A la mateixa hora i amb la mateixa càmera, el cel d'Amitges mostra més estrelles febles que el de Barcelona, amb extinció i horitzó DEM actius. El catàleg Gaia roman resident i els modes manuals es poden comparar per separat. Fora de cobertura, els valors estimats queden buits.

## Proves i evidències obligatòries

- [x] Fitxer local 2024 llegit i verificat amb MD5/SHA-256. Contrast entre dos llocs amb píxel local zero, costa, latitud alta, NoData i antimeridià.
- [x] Proves de nucli espacial, V aproximada, massa d'aire, cancel·lació i Bortle manuals.
- [x] Prova del renderitzador en Chrome. Comparació Barcelona/Amitges, Bortle manual 1/4/7/9, fora de cobertura i desactivació amb Gaia retingut. [Captures i mesures WebGL](../../evidencies/pas7.4/v1-visual/README.md)
- [x] Validació de la font, comparació amb el píxel únic i P50/P95 de consulta. [Acta de la primera integració](../../evidencies/pas7.4/verificacio-viirs-contrast.md)
- [x] Arrencada de la branca amb la biblioteca habitual i una altra instància activa. Verificació del canvi d'ubicació des dels controls de Chrome i del panell a les coordenades de la incidència d'arrencada. [Verificació a Windows](../../evidencies/pas7.4/v1-visual/README.md#verificació-de-larrencada-a-windows)

## Fora d'abast

Cúpules de skyglow, biblioteca nativa, meteorologia, dispersió espectral, una segona capa geogràfica i calibratge científic independent.

## Instrucció per a Codex

Reproduïu la comparació de Chrome quan canviïn els ancoratges, el producte, el nucli espacial o el contrast. Si es modifica la corba, actualitzeu-ne la versió i conserveu la qualificació heurística mentre no hi hagi validació independent.

## Treball pendent

Cap per a la v1 visual. Com a millora futura, la [Subfita 7.1-D](../pendent/7.1-d-zenit-sqm.md) conserva la validació independent i les condicions per publicar SQM, error i incertesa. La sensibilitat de radi/resolució i la naturalesa relativa de la font consten a l'acta original.
