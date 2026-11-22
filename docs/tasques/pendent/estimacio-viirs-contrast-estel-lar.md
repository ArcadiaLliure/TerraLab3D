# Millora transversal pendent — Estimació VIIRS i contrast estel·lar

> **Estat:** pendent. **Estat funcional:** no implementat de punta a punta. **Origen:** estudi documental del 2026-11-22. **Priorització:** madura però fora de la seqüència numerada 24–38 fins a una incorporació formal. **Punt de represa vigent:** Pas 24; no s'avança.
>
> **Dossier científic/arquitectònic obligatori:** [Estudi VIIRS i contrast estel·lar](../../estudis/contaminacio-luminica-viirs.md).

## Descripció funcional

Des de la ubicació de l'observador, el mode automàtic estima el fons nocturn al zenit emprant **només dades geogràfiques VIIRS** (amb efecte de les fonts veïnes) i mostra Bortle equivalent estimat, magnitud límit visual estimada, procedència, qualitat i incertesa. Les estrelles s'atenuen contínuament per contrast i massa d'aire; el relleu continua ocultant objectes i el picking manté paritat amb el shader.

La classificació Bortle és ordinal; un decimal és **índex interpolat aproximat**, no una observació exacta. Els modes manuals segueixen disponibles. Si no existeixen dades o calibratge, l'aplicació **no** comunica un Bortle automàtic fictici.

## Dependències i ubicació en el pla

- [Pas 7](../completat/pas7.md): aprofitar llindars, extinció i modes existents; **no** reobrir les caselles històriques.
- [Pas 15](../completat/pas15.md): perfil d'horitzó; [Pas 19](../completat/pas19-modes-optics.md): preservar modes òptics.
- [Pas 24](pas24-cataleg-recursos-descarregues.md): recursos/versionat, instal·lació, integritat, lectura local i sense descàrregues implícites.
- [Pas 25](pas25-gestor-capes.md): només si cal exposar el recurs VIIRS com a capa gestionada. No fer-ne una dependència artificial de la lògica astronòmica.
- [Pas 38](pas38-homologacio-final.md): incloure regressions VIIRS si la millora s'ha incorporat abans de l'homologació.

**No executar-la automàticament** amb «continua amb el pla» mentre el punter assenyali el Pas 24. La seva inserció formal, amb número o ordenació, s'ha de resoldre quan el Pas 24 disposi del contracte necessari, sense desplaçar el punter per ocultar tasques incompletes.

## Classificació dels treballs

| Estratègia | Element |
|---|---|
| REUSE | LightPollutionMode, SkyEnvironmentComposer, SkyVisibilityState, controls manuals, massa d'aire Kasten–Young, StarFieldRenderer/picking i recursos Gaia persistents. |
| ADAPT | LightPollutionEstimate canònic (ara duplicat), notificacions de procedència/qualitat, calibratge Bortle/visual, gestió del fallback, coherència Gaia G versus visual V. |
| NEW | Adaptador real a raster VIIRS validat i estimador zenital amb influència espacial calibrada. |
| DISCARD | Conversió directa radiància de píxel→Bortle com a model científic; dades fictícies o shader que defineixi per si mateix la ciència. |
| DEFER | Cúpules d'skyglow angular, biblioteca C/C++, meteorologia/espectre complet i nous controls instrumentals. |

## Tasques executable futures

- [ ] Verificar l'estat i la llicència precisa del recurs EOG VNL V2.1/2020; validar URL, integritat, checksum, format, CRS, capa average_masked i mètriques de cobertura. Documentar si s'actualitza a una altra versió.
- [ ] Conectar la disponibilitat del Pas 24 al port d'estimació: NoData, cèl·lules emmascarades, zeros i cf_cvg no són intercanviables.
- [ ] Definir un model de contribució espacial VIIRS i avaluar-lo contra el baseline del píxel únic, amb radi i resolució justificats.
- [ ] Calibrar les transformacions d'índex→llum zenital→magnitud límit amb observacions SQM/CCD/visual independents i separar la mostra per àrees geogràfiques. Abans de presentar resultats numèrics, publicar versió, biaix, error i incertesa del model.
- [ ] Preservar Bortle/magnitud manuals i decidir una política explícita de desactivació de contaminació, d'estat unavailable i d'absència de calibratge sense Bortle 1 fictici.
- [ ] Unificar DTOs/ports mínims, i implementar el flux Python → bridge → Three.js conservant la semàntica de revisió/cancel·lació i el catàleg Gaia retingut.
- [ ] Auditar transformació G Gaia→V i el fallback BP−RP=0,8; definir les bandes fotomètriques i la política per a colors sense mesura.
- [ ] Validar la massa d'aire a h=0° i el tram h<0° en Python, GLSL i TypeScript, sense confondre extinció amb oclusió DEM.
- [ ] Revisar factors galàctics/NGC per no comptar dues vegades la mateixa llum artificial.
- [ ] Actualitzar UI en català amb «estimat», versió/any, índex interpolat i errors; cap càrrega o descàrrega no consentida.
- [ ] Fer tests numèrics, unitats/NoData, regressions visuals Bortle 1/4/7/9, paritat shader/picking i proves de rendiment P50/P95.
- [ ] Actualitzar documentació funcional, manifests i evidències només després de demostrar-ne l'execució real.

## Criteri de sortida

Canviar d'emplaçament genera una estimació geogràfica VIIRS científicament traçable o un estat d'indisponibilitat verídic. La magnitud límit i el contrast es transmeten en deltes petits, sense retransmetre Gaia ni recalcular per gir de càmera. L'extinció creix en direcció a l'horitzó; el picking i la imatge concorden. Publicar dades de calibratge, errors, versions i evidències reproductibles.

**No es pot marcar completat** amb un descriptor, una API buida, tests només simulats o una conversió Bortle no calibrada. En aquesta intervenció del 2026-11-22 s'ha elaborat només la documentació.

## Fora d'abast

No desenvolupar ni generar cúpules, no incorporar un segon dataset de contaminació, no introduir plugins natius ni dispersió espectral durant aquesta vertical. La futura biblioteca C/C++ substituirà la implementació interna de l'estimador, no el contracte de visibilitat que consumeix Three.js.
