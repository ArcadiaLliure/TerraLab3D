# Inventari funcional verificat

El color estel·lar usa el model empíric `terralab.gaia-teff-srgb.v2` (`BP−RP → Teff` PCHIP monòton) amb Johnson B−V separat, integral XYZ i sRGB/D65, i blanc neutre en absència d'índex. [Oracle independent, distribució real i límits](evidencies/pas19.1/color/README.md). El descriptor binari identifica el model; la magnitud i els índexs publicats no es modifiquen.

L'[ajust del revelat d'Orió](evidencies/pas19.1/orio/README.md) retira el pedestal gris i estira la luminància amb cromaticitat preservada i tractament dels blancs fora de gamut. Verificat en càmera i telescopi fotogràfic, DPR 1/2, Firefox/Chromium; resposta lineal i contorns NGC preservats. És un calibratge relatiu de presentació, sense nebulositat detallada ni homologació absoluta del detector.

La [correcció de les Plèiades i NGC](evidencies/pas19.1/pleiades/README.md) verifica deu membres brillants fins al buffer, ales òptiques abans de la saturació i contorns NGC en passada posterior al detector, amb amplada constant en pantalla i sense amplificació pel revelat. Els paràmetres òptics de referència provenen del model Python; el calibratge fotogràfic complet continua obert.

El [Pas 19.1](tasques/completat/pas19.1-apilat-fotografic.md), integrat a `main` (`5c23454`) com a `completat per ajust d'abast`, incorpora sèrie fotogràfica V3: N captures, segons per presa, integració, revelat `asinh` sense doble gamma, preset geomètric 90D i telescopi Visual/Fotogràfic. Clic simple sense moviment i doble clic amb centrat comprovats a Firefox/Chromium. La [millora del realisme estel·lar](evidencies/pas19.1/realisme-estellar/README.md) aplica PSF física (Moffat β=1.8 en fotografia V3 amb sostre `capSens`, β=2.5 en visual/ull nu), difracció òptica subtil, composició HDR lineal, anti-inflament al zoom, profunditat visual telescòpica real i con profund vectoritzat sense artefacte circular en gran angular. El recurs gestionat ESO aporta fons difús relatiu (`1,4°`) i atribució visible. Les quatre verificacions d'homologació absoluta restants queden traslladades al [Pas 38](tasques/pendent/pas38-homologacio-final.md).

L'estat dels passos següents conserva els seus criteris pendents.

Aquest inventari separa tres realitats que abans es barrejaven:

- **observable**: la capacitat està connectada a l'entrypoint real, produeix comportament visible i té proves/evidències;
- **parcial**: existeix una vertical útil, però no cobreix encara el resultat funcional consolidat;
- **esquelet**: hi ha models, càlculs, ports o interfícies de renderer, però no una experiència executable de punta a punta.

La font de veritat de l'ordre i del tancament és el [pla de millores](README.md). L'existència d'un directori sota [`domain/`](../backend/src/terralab3d/domain/) no certifica implementació.

## Capacitats observables

| Capacitat | Evidència principal | Abast verificat |
|---|---|---|
| Entorn, càmera, bridge, observador i temps | [Passos 1–4](README.md#passos-completats) | Entrada real, escena, càmera, ubicació, temps i HUD. |
| Identitat visual i captura PNG | [Pas 1.1](tasques/completat/pas1.1-identitat-visual-captures.md) | Favicon, «Quant a», manifest d’icones i captura sense panells amb marca d’aigua opcional a `main`. |
| Catàlegs estel·lars, picking i selecció | [Passos 5–6 i 12–13](README.md#passos-completats) | Selector SIMBAD/Gaia/Combinat; Baixar obre el gestor amb magnitud configurable V o G, ampliació incremental, pausa i represa. Gestió Gaia amb verificació local i eliminació confirmada. Biblioteca auditada: 43.701.261 registres Gaia fins a G=15 i 40.811 SIMBAD fins a V≤8 (40.416 residents). General combinat: 62.943 fonts; profunditat local per camp als tres modes, sense tall fix 8. Bandes i namespaces preservats; IAU-CSN aporta 339 noms. [Píxel, picking i gestió](evidencies/pas5.1/biblioteca-profunditat/README.md); [homologació pendent](tasques/pendent/pas5.1-cataleg-estellar-simbad.md). |
| Cel, atmosfera i contaminació lumínica | [Pas 7](tasques/completat/pas7.md) | Dia/nit/crepuscle, Bortle i magnitud límit. [Camp estel·lar a ull nu verificat](evidencies/pas5.1/fotometria-bortle/README.md) a Bortle 1–9: PSF sense desaparició subpíxel, resposta de flux lineal separada de detecció, efecte real dels controls i picking coherent. Meteorologia real i calibratge personal de l'observador queden fora. |
| Estimació geogràfica VIIRS i contrast estel·lar | [Subfita 7.4](tasques/completat/estimacio-viirs-contrast-estel-lar.md) · [Validació XOCL i captures WebGL](evidencies/pas7.4/xocl-2024/README.md) | Brillantor zenital estimada amb ajust XOCL, Bortle i magnitud límit derivats, fons neutre, Gaia retingut i horitzó DEM. Extrapolació de confiança baixa fora del domini català mostrejat. |
| Sistema Solar i il·luminació | [Passos 8, 8.5, 8.6 i 8.7](README.md#passos-completats) | Posicions/aparença, orientació lunar coherent en arrossegar l’hora, actius planetaris i il·luminació física. |
| Eclipsis i trajectòries solars | [Pas 9](tasques/completat/pas9.md) | Cerca SPICE, separacions i trajectòries aparents de cossos suportats. |
| Via Làctia i cel profund | [Passos 10–11](README.md#passos-completats) | Planck/galàctic i catàleg OpenNGC renderitzats. |
| Traces circumpolars | [Pas 14](tasques/completat/pas14.md) | Exposició temporal i renderer incremental. |
| Horitzó i terreny | [Passos 15–16](README.md#passos-completats) | DEM local, perfil i oclusió, quadtree de tessel·les persistents amb ombres locals direccionals al DEM proper, progrés i cobertura separats, picking i Goto amb verificació de la ruta. |
| Òptica i observació instrumental | [`ObservationModeController.ts`](../frontend/src/application/ObservationModeController.ts), [`observation_coordinator.py`](../backend/src/terralab3d/application/observation_coordinator.py), [Pas 19](tasques/completat/pas19-modes-optics.md) i [Pas 19.1](tasques/completat/pas19.1-apilat-fotografic.md) | Modes `eye/camera/telescope`, overlays retinguts, perfils persistents, apilat V3 i telescopi fotogràfic, revelat `asinh` sense doble gamma, PSF Moffat `β=1.8` / `β=2.5` amb espícules coherents, composició HDR lineal, anti-inflament al zoom, profunditat visual telescòpica, consulta profunda vectoritzada sense rodona central en gran angular, i Via Làctia difusa relativa ESO. Calibratge Bayer comercial, traces saturades i variància ESO en SNR traslladats al Pas 38; nebulositat fina al Pas 27. |
| Eines de mesura esfèrica | [Pas 21](tasques/completat/pas21-eines-mesura.md) | Quatre eines esfèriques editables (regla, quadrat, rectangle, cercle), historial undo/redo, batches retinguts, labels projectats i persistència versionada. |
| Camps estel·lars per connexió | [Protocol 3](../contracts/README.md) · [Dues vistes i continuïtat](evidencies/pas5.1/seguiment-continu/README.md) | Consultes, revisions, cancel·lació, recursos profunds i picking amb propietari. Tancar una vista allibera les seves dades; reconnectar no substitueix el camp d'una altra. Temps, catàleg i configuració instrumental compartits; obrir una vista no els modifica. No implementa observadors científics independents. |
| Trajectòries i visibilitat sobre l'horitzó real | [Pas 22](tasques/completat/pas22-trajectories-visibilitat.md) | Trajectòries temporals, sortides i postes actualitzades amb l'altura ocular, curvatura en sectors sense DEM i creuaments refinats del limbe dels cossos amb disc. |
| Consulta de franges i preselecció espacial | [Pas 22.1](tasques/pendent/pas22.1-motor-visibilitat.md), [Pas 31.1](tasques/completat/pas31.1-consulta-espacial-visibilitat.md) | Lot amb horitzó compartit i consulta OpenNGC amb franges idèntiques a l'exhaustiva amb DEM real a dues cotes. La selecció interactiva amb DEM real resta per al Pas 22.1. |
| El millor d'aquesta nit | [Pas 31](tasques/pendent/pas31-millor-nit-planificador.md) | Cinc recomanacions de cel profund, targeta que centra i finestra amb tot el rànquing cercable, orientació i SVG per tipus. El planificador continua pendent. |
| Constel·lacions IAU, figures pròpies i estil d'overlays | [Pas 23](tasques/completat/pas23-constellacions.md) | Catàleg immutable de 88 constel·lacions IAU, Serpens desconnectada, cerca i seguiment del centre amb el Pas 22, snapping i edició d'usuari (16 px CSS), persistència atòmica `constellations.v1.json` i estil compartit `OverlayLineStyle` de nucli definit i halo subtil per a constel·lacions, mesures, NGC i trajectòries. |

## Capacitats parcials

| Capacitat | Implementació observable actual | Què no s'ha de donar per fet | Pla |
|---|---|---|---|
| Superfície categòrica | [`land_cover_coordinator.py`](../backend/src/terralab3d/application/land_cover_coordinator.py), adaptadors raster i [`LandCoverTextureManager.ts`](../frontend/src/view/three/terrain/LandCoverTextureManager.ts) | El refinament visual/semàntic avançat queda consolidat al Pas 29. | [17](tasques/completat/pas17-superficie-progressiva.md), [29](tasques/pendent/pas29-superficie-semantica.md) |
| Catàleg de recursos i descàrregues | Catàleg de manifests i descàrregues bàsiques | Gestor de capes integrat i selecció interactiva d'AOI | [24](tasques/pendent/pas24-cataleg-recursos-descarregues.md) |
| Recursos del Sistema Solar | Posicions i textures planetàries bàsiques | Gestor unificat de recursos i textures d'alta resolució | [26](tasques/pendent/pas26-recursos-sistema-solar.md) |
| Recursos d'espai profund | Catàleg OpenNGC i pols Planck carregats | Carta d'espai profund interactiva i descàrrega progressiva | [27](tasques/pendent/pas27-recursos-espai-profund.md) |
| DEM multiproveïdor | Carregador DEM local i tiling retingut | Descobriment automàtic de proveïdors i mosaic dinàmic | [28](tasques/pendent/pas28-dem-multiproveidor.md) |
| Superfície semàntica i TLST | Superfície categòrica base (Pas 17) | TLST, ontologia i arbre de refinament semàntic | [29](tasques/pendent/pas29-superficie-semantica.md) |
| Motor general d'efemèrides | Descoberta automàtica mòbil–mòbil i mòbil–OpenNGC (amb l’annex oficial, M45 inclòs), mínims i solapaments SPICE visibles per als dos actors segons el pas 22, filtre de contrast solar per magnitud i altura, paginació i cancel·lació | Contactes, casos tangencials i homologació ampliada | [32](tasques/pendent/pas32-motor-efemerides.md) |
| Cercador d'objectes i efemèrides | Resum precalculat amb fins a cinc fites, seguiment i etiquetes dels actors, i cerca avançada automàtica de fins a dos anys | Acció «Afegir al pla» pendent del pas 31 | [33](tasques/pendent/pas33-cercador-objectes-efemerides.md) |
| Miniatures i animacions d'efemèrides | Discos aparents estàtics o animats sota demanda en escena aïllada | Escena científica completa, miniatures automàtiques i homologació ampliada | [34](tasques/pendent/pas34-previsualitzacions-efemerides.md) |
| Pestanya d'eclipsis | Resum plegable amb fins a cinc eclipsis locals (visibles o totals ocults pel relleu), contactes, durades i percentatge cobert amb SPICE, avatar del màxim local, relleu del pas 22 i salt al tram visible i catàleg mundial NASA opcional (cinc anys per consulta) | Homologació amb DEM real i tots els nuclis | [35](tasques/pendent/pas35-pestanya-eclipsis.md) |
| Esdeveniments de planetes i Lluna | Vuit fites geocèntriques per cos aplicable en 365 dies | Homologació ampliada de proves i recursos | [36](tasques/pendent/pas36-esdeveniments-objectes.md) |
| Skyglow direccional atmosfèric (7.1-C) | Solucionador integrat per raig amb dispersió Rayleigh/Mie i projecció a `DataTexture`. | Falta calibratge absolut (SQM) i homologació final. La claror lunar es tracta per separat a 7.1-E. | [7.1-D](tasques/pendent/7.1-d-zenit-sqm.md) |
| Claror lunar atmosfèrica (7.1-E) | Activada per defecte a ull nu a `main`, amb control independent: gradient de camp ample, aurèola lunar local i pèrdua suau de contrast també al selector, amb dispersió empírica separada del disc i una exposició visual comuna per al fons natural. El disc a ull nu comparteix el fons atmosfèric i incorpora extinció cromàtica pròpia. El control de claror no modifica la llum reflectida del disc ni la llum directa. El control de visibilitat de la Lluna sí que els amaga amb la claror i les ombres. L'SQM/Bortle de referència es manté. | No és fotometria calibrada; resten proves amb DEM real, rendiment i diagnòstic a la interfície. | [7.1-E](tasques/pendent/7.1-e-lluna.md) |
| Llums nocturns terrestres procedimentals (7.3) | **Suspès (2026-09-22).** Primer prototip funcional observable: generador procedimental determinista basat en el camp emissiu B, conservació matemàtica del pes visual, capa Three.js (`GroundLightsLayerRenderer`) amb `InstancedMesh`, oclusió de relleu DEM, controls a EarthPage. [Evidències](evidencies/pas7.3/certificacio-prototip-llums-2026-09-20.txt). **Representació ordinària desactivada** per decisió funcional: la distribució procedimental no disposa de base geogràfica real. El codi es conserva íntegre. El camp VIIRS i el skyglow atmosfèric continuen operatius. | Reactivació condicionada a vectorització geogràfica (ciutats, carreteres, elements territorials). | [7.3](tasques/pendent/7.3.md) |

## Capacitats en esquelet o pendents

| Capacitat | Estat actual | Pla |
|---|---|---|
| Font OpenGeoHub/VIIRS 2024 i derivats per a llum nocturna | Completat com a font: una variant 2024 verificada en el catàleg, importació o descàrrega amb represa i recuperació, lectura Rasterio per finestres i derivats 32/128/512 amb màscara, àrea geodèsica, hashes i manifest atòmic a la biblioteca configurada. El proxy té unitat desconeguda i encara no produeix cel, SQM ni Bortle; els modes manuals del Pas 7 continuen disponibles. [Homologació](evidencies/pas7.1-a/homologacio-font-viirs-2026-09-20.txt). | [7.1-A](tasques/completat/7.1-a-font-viirs.md) |
| Camp emissiu georeferenciat (7.1-B) | Completat com a camp emissiu: índex multiresolució mmap `ViirsEmissionIndexBuilder`, consultes geogràfiques per punt, finestra i radi WGS84 amb `RasterGroundEmissionField`, cotes DEM integrades amb `ElevationPort`, hipòtesis angulars d'emissió normalitzades i immutabilitat científica independent de la visualització o sprites. [Certificació](evidencies/pas7.1-b/certificacio-camp-emissiu-2026-09-20.txt). | [7.1-B](tasques/completat/7.1-b-emissio.md) |
| Gestor de capes Cel/Terra | Pendent d'implementació | [Pas 25](tasques/pendent/pas25-gestor-capes.md) |
| Plate solving i comparador foto/simulació | Pendent d'implementació | [Pas 30](tasques/pendent/pas30-plate-solving.md) |
| Planificador d’observació | Pendent; el panell de recomanacions ja és operatiu. | [Pas 31](tasques/pendent/pas31-millor-nit-planificador.md) |
| Trànsits pel meridià | Pendent. Consulta local de la Lluna i els planetes, de dia i de nit. | [Pas 36.1](tasques/pendent/pas36.1-transits-meridia.md) |
| Trànsits davant del Sol i ocultacions lunars | Observable a `main`: trànsits de Mercuri i Venus i ocultacions lunars amb contactes i trams visibles; els trams diürns de les ocultacions requereixen el filtre de «Més…». Homologació ampliada pendent. | [Pas 36.2](tasques/pendent/pas36.2-transits-solars-ocultacions.md) |
| Nomenclàtor GeoNames empaquetat | Pendent d'implementació | [Pas 37](tasques/pendent/pas37-geonames-empaquetat.md) |
| Homologació final, recuperació i rendiment | Pendent d'implementació | [Pas 38](tasques/pendent/pas38-homologacio-final.md) |

## Regla d'actualització

Quan es completa un pas, aquest inventari s'ha d'actualitzar amb l'enllaç a la implementació observable i a les proves. No es promociona una fila perquè s'hagin creat carpetes, protocols, DTOs o renderers de només interfície.
