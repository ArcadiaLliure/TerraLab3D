# Estudi i decisió tècnica — Contaminació lumínica VIIRS i contrast estel·lar

> **Data de l'estudi:** 2026-11-22. **Estat:** estudi documental complet; implementació pendent. **Base:** branca `main` de TerraLab3D, auditada mitjançant lectura del codi i dels documents. **Tipus d'evidència:** inspecció estàtica i bibliografia; no s'han executat ni proves de runtime ni calibratges de camp.
>
> **Tasca associada:** [Estimació VIIRS i contrast estel·lar](../tasques/completat/estimacio-viirs-contrast-estel-lar.md).
>
> **Aplicació posterior:** la subfita 7.4 aprova una v1 visual amb dos ancoratges i el producte OpenGeoHub VIIRS 2024 verificat a 7.1-A/B. Publica Bortle i magnitud límit heurístics amb qualificació visible. Els criteris d'aquest estudi per a una estimació científicament calibrada es mantenen com a treball futur. L'auditoria que segueix descriu l'estat anterior a la implementació.

## 1. Objectiu, límits i terminologia

Estimar, des d'una posició geogràfica, les **condicions nocturnes zenitals de visibilitat a ull nu** a partir d'un únic producte geogràfic: radiància nocturna VIIRS DNB (Earth Observation Group, EOG). Publicar un **índex Bortle equivalent estimat**, una **magnitud visual límit zenital estimada** i paràmetres de contrast, conservant l'extinció atmosfèrica segons altura, el crepuscle i l'oclusió del relleu que ja existeixen.

*Únic producte geogràfic* no vol dir conversió directa píxel→Bortle: les observacions SQM/fotomètriques publicades s'utilitzaran com a **dades de validació/calibratge del model**, no com a segona capa geogràfica en temps d'execució. L'altitud de l'observador i el perfil de relleu continuen servint al càlcul geomètric/atmosfèric; no són una altra font de contaminació lumínica.

No són objectius d'aquesta vertical: cúpula angular real d'skyglow, dispersió radiativa espectral, núvols/meteorologia en directe, efectes lunars nous, calibratge del telescopi/càmera, biblioteca C/C++, canvis de codi en aquesta fase documental.

**Distincions:** radiància ascendent VIIRS (nW·cm⁻²·sr⁻¹) ≠ luminància del cel observat (cd·m⁻²) ≠ brillantor SQM zenital (mag_SQM/arcsec²) ≠ magnitud d'una estrella puntual (mag V) ≠ classe Bortle (ordinal qualitativa). La magnitud límit és una estimació perceptiva amb dependència de l'observador; no és una propietat única de la radiància.

## 2. Auditoria del repositori

| Peça auditada | Evidència directa | Diagnòstic i decisió |
|---|---|---|
| backend/src/terralab3d/domain/light_pollution/calculations.py | Bortle→m_lim = 7,6 − 0,5(B−1); inversa; llindars SQM→Bortle; corba normalitzada de brillantor; tres modes | **REUSE** dels modes i el mecanisme. La recta i els llindars són heurístiques de paritat amb TerraLab, no lleis físiques; **ADAPT** del mode automàtic amb calibratge justificat. |
| domain/light_pollution/models.py i ports.py | LightPollutionEstimate es declara a ambdós; el port abstracte només exposa SQM, Bortle i origen | **ADAPT** i unificar el DTO en implementar; incorporar estat, cobertura, banda/calibratge, versió, qualitat i causa d'indisponibilitat sense duplicar models. |
| domain/light_pollution/ports.py i infrastructure/adapters/light_pollution/adapter.py | UnavailableLightPollutionEstimator retorna sempre unavailable; l'adaptador d'infraestructura és una especificació abstracta | **NEW** adaptador real VIIRS; no atribuir-hi cap lectura raster existent. |
| infrastructure/resources/layer_database.py | ResourceId earth.light_pollution.dvnl declara EOG VNL V2.1 2020, GeoTIFF comprimit, URL original, categoria LIGHT_POLLUTION i llicència genèrica «Open Data» | **REUSE/ADAPT** amb gestor del Pas 24; verificar exactament URL, versió, cobertura, disponibilitat, llicència i checksum abans de consumir el recurs. Descriptor ≠ fitxer instal·lat ni estimador operatiu. |
| domain/sky_background/sky_environment.py | SkyEnvironmentComposer té set_automatic_estimate(), automatic_bortle=None, source=unavailable; la composició consumeix l'estat | **REUSE**; no s'ha localitzat una invocació efectiva de set_automatic_estimate() des del flux d'observador. Cal completar connexió i invalidació per revisions. |
| domain/atmosphere/calculations.py | Airmass Kasten–Young; pèrdua k·(X−1); default k=0,25 mag/airmass; extinció independent de Bortle | **REUSE** i verificar els dominis d'altura i els valors per defecte. |
| domain/sky_background/visibility.py | Publica zenith_magnitude_limit, extinction_coefficient, twilight_suppression, fade_width_mag i sky_brightness_normalized | **REUSE** el contracte mínim; distingir brillantor de cel física de valor normalitzat per al material. |
| frontend/src/view/three/shaders/starShader.ts i picking/StarVisibilityEvaluator.ts | Fan servir límit zenital, massa d'aire i fade; shader talla per horitzó; llindar de render alfa 0,02 i picking 0,05 | **REUSE** amb proves de paritat; la fórmula GLSL/TS clampa l'altura a −5°, mentre que Python clampa a 0°: investigar la discrepància sota l'horitzó matemàtic. |
| frontend/src/contracts/sky_environment_contracts.ts, SkyPage.ts, WebSocketBridge.ts | Snapshots amb mode, font, Bortle, SQM i visibilitat; selector automàtic/manual; text bàsic sobre la font | **ADAPT** només els camps/procedència necessaris i la presentació; preservar els modes manuals i les ordres existents. |
| infrastructure/adapters/star_catalog_adapter.py i domain/stars/models.py | Un batch pot prendre phot_g_mean_mag com a mag, amb bp_rp per color i fallback 0,8 quan manca | **AUDIT/ADAPT** fotomètric: Gaia G no equival a Johnson V; no aplicar un llindar V a G sense tractament explícit de la banda. |
| domain/galactic/calculations.py i domain/deep_sky | Visibilitat difusa relacionada amb brillantor normalitzada i/o Bortle; els objectes extensos no obeeixen un simple m_lim puntual | **REUSE/VALIDATE** les vies de contrast; evitar el doble comptatge de penalitzacions. No prometre un model físic d'objectes extensos en aquest pas. |

**Deute documental històric:** el Pas 7 tancat i el port es refereixen a la integració raster del «Pas 23» de l'antic pla; el Pas 23 actual tracta constel·lacions. No reobrir ni desmarcar el Pas 7: la integració automàtica VIIRS queda explícitament com a millora pendent i subordinada al gestor de recursos del Pas 24. Una casella històrica marcada sobre mode automàtic no constitueix evidència d'una connexió VIIRS funcional en el codi actual.

**Deute funcional observable del mode automàtic:** sense estimació, resolve_light_pollution_state() publica bortle_class=None però manté zenith_magnitude_limit=7,6 i artificial_sky_brightness=0. Aquest **cel numèric ideal** és un fallback visual de l'algorisme actual, no una estimació de les condicions de l'emplaçament; la UI ha d'explicitar-ho o oferir un valor manual, mai atribuir-lo a VIIRS.

## 3. Producte VIIRS: dades, llicència i límits

EOG documenta el producte anual VIIRS VNL V2: raster GeoTIFF comprimit, unitats nW/cm²/sr, EPSG:4326, malla de 15 segons d'arc aproximadament 500 m a l'equador; la fitxa descriu cobertura 75°N–65°S per la variant indicada. Al repositori es declara la variant V2.1/2020 (average_masked); **no s'ha comprovat descarregant el fitxer** que la URL sigui accessible i que l'arxiu sigui íntegre. EOG també publica V2.2: no substituir silenciosament una sèrie per una altra.

Una radiància 0 del producte *masked* pot representar fons emmascarat; la manca de cobertura vàlida, un píxel NoData i una zona no il·luminada **no són equivalents**. Cal llegir les metadades/màscares i, quan correspongui, el producte cf_cvg. No es pot suposar que un número 0 equival a contaminació nul·la. En longituds i latituds amb cobertura insuficient, comunicar unavailable.

La pàgina EOG indica que **molts** productes tenen llicència CC BY 4.0, no pas necessàriament tots. El camp actual «Open Data» no demostra els drets exactes de VNL V2.1/2020. **Bloquejant per a distribució:** identificar variant/versió precisa al document de llicències EOG i conservar atribució, avís, cita i condicions; no fer redistribució automàtica fins verificar-ho. Cal registrar també checksum, data de publicació, data d'observació, producte/capa, vigència i ús local.

La DNB observa aproximadament 0,5–0,9 μm: l'emissió blava dels LED blancs està subrepresentada, i la radiància ascendent no és la llum que arriba a l'observador. L'enllumenat llunyà, la propagació, l'orografia, els aerosols, els espectres, els núvols i la temporalitat afecten el resultat. VIIRS anual **no** és mesura del cel real d'aquesta nit.

Fonts de producte: [EOG VNL i especificacions](https://eogdata.mines.edu/products/vnl/), [licències de productes EOG](https://eogdata.mines.edu/files/EOG_products_CC_License.pdf), [Elvidge et al. (2021)](https://doi.org/10.3390/rs13050922).

## 4. Alternatives estudiades i decisió

| Mètode | Cost i avantatge | Limitació | Decisió |
|---|---|---|---|
| A. Radiància només al píxel de l'observador → classe Bortle amb regla directa | Lectura O(1), molt senzill | Error greu a paratges foscos pròxims a ciutats; no hi ha conversió universal VIIRS→Bortle | **Descartar com a resultat científic**. Només baseline de comparació. |
| B. Contribucions espacials VIIRS → índex de brillantor zenital → calibratge observacional → magnitud límit/índex Bortle | Una sola font geogràfica; complexitat moderada; motor substituïble | El nucli espacial i les funcions empíriques requereixen justificació i calibratge extern | **Recomanació per a V1 simplificada**. |
| C. Mapa precalculat de skyglow derivat de VIIRS o atlas de tercers | Consulta ràpida | Constitueix un model/dataset derivat addicional i sovint amb any/atmosfera/calibratge tancats; trencaria el criteri VIIRS únic com a recurs de runtime | **Referència de validació, no entrada a runtime V1**. |
| D. Transferència radiativa física, dispersió espectral i cúpules angulars nadiues | Màxima extensibilitat/riquesa | Complex, car de construir/calibrar, fora de l'abast | **Posterior** darrere la mateixa frontera de resultats. |

L'estudi de Falchi et al. (2016) no llegeix un píxel per obtenir Bortle: estima brillantor artificial del **cènit** propagant espacialment les fonts VIIRS i calibra amb mesures terrestres. És la justificació d'A→B, **no** una autorització per copiar els seus paràmetres, convertir directament unitats o confondre el producte EOG amb el seu atlas. El treball de Duriscoe et al. (2018) presenta una simplificació calibrada amb observacions V; és una referència de comparació, no una implementació automàtica.

## 5. Model matemàtic proposat i grau de certesa

### 5.1 Índex d'emissions espacial (heurística explícita)

Per a una ubicació x i píxels i vàlids del raster:

    S_theta(x) = suma_i [ L_i · A_i · K_theta(d_i, x, i) ]

- L_i: radiància VIIRS en nW·cm⁻²·sr⁻¹; A_i: superfície efectiva del píxel, corregida per latitud/projecció.
- K_theta: nucli no negatiu, amb unitats/normalització definides, que aproxima l'efecte de la distància. El seu paràmetre theta **s'ha de calibrar**, no escollir perquè «quedi bonic». El valor S_theta és un índex intermedi, **no** luminància del cel fins a demostrar una calibració dimensional.
- Radi de suport, reducció espacial i compromís error/rendiment són objecte de comparació empírica. Falchi et al. van considerar fins a ~195 km per a una aplicació científica concreta; aquesta xifra **no** és un radi universal imposat a TerraLab3D.
- Gestionar NoData, costums de màscara, coordenades antimeridià, latituds elevades, cel·les a la costa i cobertura incompleta. No substituir sectors no mesurats per zeros vàlids.

### 5.2 Calibratge zenital (empíric, no suposat)

Calibrar amb observacions SQM/CCD **de referència** (nits sense núvols, lluna controlada, dades georeferenciades, amb data, instrument, qualitat i partició espacial):

    mu_SQM,z = f_theta(S_theta, context de calibratge)

Les mostres de camp constitueixen etiquetes de calibratge i validació offline; en ús normal, la **radiància geogràfica d'entrada segueix essent exclusivament VIIRS**. Cal separar entrenament i prova per **regions geogràfiques**, no únicament per píxels veïns de la mateixa ciutat. Comparar error/biaix per classes de brillantor, zona rural/urbana, costa i distància a nucli il·luminat.

Quan el model emprés **luminància** i no una magnitud SQM, fer la suma de components naturals i artificials en unitats lineals compatibles, i **després** aplicar la conversió logarítmica amb la seva banda i zero fotomètric especificats. Mai sumar magnituds o tractar mag/arcsec² com una magnitud puntual.

### 5.3 Magnitud límit visual (empírica/perceptiva)

    m_lim,V,z = g_phi(mu_SQM,z, perfil de visió de referència)

La funció g_phi ha de ser monotònica sota condicions comparables i calibrada/documentada per a un observador convencional adaptat a la foscor. El model de contrast visual depèn també de banda, experiència, edat, transparència i adaptació; no inferir precisió instrumental a partir de l'estimació espacial. La relació actual:

    m_lim = 7,6 − 0,5 · (Bortle − 1)

s'ha de conservar **només com a heurística històrica dels controls manuals i baseline**, no convertir-la per defecte en llei de l'estimador VIIRS ni en veritat que es retroalimenti a Bortle.

**Condició d'entrada de la implementació automàtica:** abans de publicar estimacions numèriques amb font «dataset», disposar d'un calibratge verificable, una validació independent i la funció precisa versionada. Sense això, només es pot presentar una aproximació exploratòria explícitament identificada, mai un Bortle estimat fiable.

### 5.4 Bortle equivalent (interpretació ordinal)

Bortle és una **classificació qualitativa de nou nivells**, basada també en objectes visibles i aspecte de la Via Làctia, no una escala mètrica contínua. Estimar una **classe ordinal** i, opcionalment, un **índex interpolat** amb una taula d'ancoratges documentada entre magnitud límit/SQM i classes. Si el model retorna 4,3, mostrar «Bortle equivalent estimat 4,3 (índex interpolat; classe aproximada 4–5)», no «Bortle mesurat 4,3». Sense validació, cap decimal addicional encara que internament hi hagi float.

No usar Bortle i m_lim com dues penalitzacions independents sobre la mateixa contribució artificial: evitar el doble recompte als factors de Via Làctia/NGC.

### 5.5 Altura, crepuscle, relleu i fotometria estel·lar

Conservar l'extinció de Kasten–Young (1989) per a l'altura sobre l'horitzó astronòmic:

    X(h) = 1 / [ sin(h) + 0,50572 · (h + 6,07995)^(-1,6364) ]
    m_lim,V(h) = m_lim,V,z − k · [X(h) − 1] − penalitzacio_crepuscle

Aquí h és en graus al terme additiu, en radians per al sinus; k en mag/massa d'aire. El valor k=0,25 és un **default de la simulació**, no una observació meteorològica. La regla actua sobre el límit per a altura, sense introduir un segon factor artificial segons azimut (reservat al futur model de cúpules). A l'horitzó real, l'oclusió del DEM elimina físicament objectes ocults. Definir comportament per h<0° i comprovar la discrepància actual Python (clamp 0°) vs shader/picking (clamp −5°).

Gaia DR3 fot_G és banda **G**, no Johnson **V**. Quan la fotometria i el color BP−RP siguin fiables, avaluar la transformació oficial Gaia DR3 G−V=f(BP−RP), amb el rang vàlid, incertesa i efectes en la brillantor aparent. Com que el codi substitueix BP−RP absent per 0,8, **no considerar aquest valor sintètic un color mesurat**. Etiquetar la banda original i fixar política quan manca color (no convertir sense avisar, o mantenir criteri aproximat explícit). Afecta especialment les estrelles llindar i la comparació render/picking.

Les decisions de luminància del fons, limitació d'estrelles puntuals i contrast de fonts difuses no s'han de confondre: la magnitud integrada d'una galàxia no n'assegura la detecció a ull nu. Preservar el motor actual i auditar el doble recompte abans de tocar NGC/Via Làctia.

## 6. Flux futur, contracte mínim i substitució nativa

    Posició geogràfica / revisió
       → cas d'ús Python (canvi d'emplaçament)
       → recurs VNL instal·lat, versionat, validat (Pas 24)
       → port de lectura de radiàncies/geofinestra (infraestructura)
       → estimador VIIRS de contrast zenital (domini/aplicació)
       → LightPollutionEstimate canònic + qualitat + procedència
       → SkyEnvironmentComposer / SkyVisibilityState autoritatius
       → bridge WebSocket: només snapshot/delta petit
       → shader Three.js + picker TS (mateixos paràmetres)
       → UI: classe, mag límit, font, estat i advertiments

**Contracte conceptual necessari, sense crear avui noves interfícies:**

- Entrades: latitud/longitud (graus WGS84), revisió d'ubicació, versió del model i recurs validat; altura només quan el mètode la justifiqui.
- Resultats: available/status, provenance (producte VNL/any/capa/checksum), estimated_bortle_index nullable, approximate_bortle_class nullable, limiting_magnitude_V_zenith nullable, sky_brightness_metric i unitat/banda si calibrada, calibration_id, quality_flags i cause quan no hi ha dades.
- Separar valors **estimats** dels valors de configuració **manuals**. El consumidor pot exposar només els uniforms indispensables; no forçar cada camp nou pel bridge si la UI no el necessita.
- Descartar resultats de peticions d'ubicació antigues i no recalcular per simple rotació de càmera. Memòria i caché amb clau de recurs + versió + model + posició quantitzada documentada. No transferir raster a TS ni Gaia al canviar Bortle.
- La futura biblioteca C/C++ substituirà la implementació del **motor d'estimació** darrere del mateix port de negoci; pot produir un zenit equivalent i, quan s'ampliï explícitament el contracte, una descripció angular de skyglow. **No crear avui un camp angular buit, ABI, FFI, shader de cúpula ni cap simulació de dispersió.**

La separació Python calcula → TypeScript transporta → Three.js pinta queda preservada. La CPU de picking i el GLSL poden reproduir una *expressió fotomètrica ja definida per Python* sense reclamar autoritat per calibrar el model.

## 7. Interfície i degradació

**Mode automàtic amb dades/calibratge suficients:**

> Contaminació lumínica — Automàtic (VIIRS, estimat)  
> Bortle equivalent aproximat: 4,3 (classe 4–5; índex interpolat)  
> Magnitud límit visual zenital estimada: 5,9 mag V  
> Font: EOG VIIRS VNL [versió i any] · Model [versió] · Precisió: orientativa  
> No prediu núvols, lluna ni contaminació direccional de la nit actual.

Els números anteriors són **exclusivament un exemple d'UI, no un resultat de càlcul ni de calibració**. La UI no ha de mostrar un decimal si els assajos no el justifiquen.

**Sense dades:** «VIIRS no disponible / fora de cobertura / recurs no instal·lat / calibratge absent». Bortle i m_lim **desconeguts**; oferir mode manual o representar una simulació base **etiquetada com a no estimada**. No anunciar Bortle 1 només perquè el valor d'algorisme retornat sigui m_lim=7,6. No descarregar datasets sense acció explícita i no falsificar «estimació» amb un fallback.

**Sense contaminació activada:** és un escenari contrafactual de simulació («sense contaminació artificial»), no prova que l'emplaçament sigui Bortle 1. Els modes manuals i la seva semàntica actual es mantenen.

## 8. Pla de proves i criteris d'acceptació (implementació futura)

| Bloc | Assaigs obligatoris | Acceptació |
|---|---|---|
| Dataset | Descompressió real VNL V2.1/2020, metadades, CRS, resolució, checksum, llicència, atributs NoData/zero/màscara/cf_cvg, versions compatibles | No s'estima en bytes/cel·les absents o inválids; font i versió visibles; dades no autoritzades no redistribuïdes. |
| Model geogràfic | Mateix píxel amb ciutat a 10–100 km vs camp remot; transició urbana; costes; alta latitud; antimeridià; prova de radi espacial i resolució | Reprodueix influència veïna sense discontinuïtats artefactuals; documenta radi/errores; zero vàlid ≠ NoData. |
| Calibratge | Separació geogràfica train/test, mostra de zones fosques i urbanes, nits controlades, SQM/CCD, biaix i RMSE/MAE en mag/arcsec² i estimació NELM | Publicar residus i incertesa per grup; establir llindars d'acceptació **abans** de donar per bona la implementació, no inventar-los ara. |
| Física | X(90°)≈1; X(0°) finit ≈38; pèrdua creix en baixar d'altura; k=0 desactiva extinció; crepuscle i eclipse es preserven | No NaN/Inf; resultats del domini coherents amb shader i picking en l'interval vàlid. |
| Fotometria | Estrella blava/vermella amb igual G però diferent V, BP−RP absent/NaN, bandes i transformació per intervals Gaia | Mateixa banda/llindar en shader i picker; no tractar color fallback com a mesurat. |
| Visibilitat | Mòduls estrelles/NGC/Via Làctia, Bortle 1,4,7,9 manuals, límits del fade, alfa render 0,02 i picking 0,05, oclusió de relleu | Continuïtat visual, sense estrella invisible seleccionable segons política d'alfa, sense doble penalització artificial. |
| Estat i UX | Automàtic sense fitxer, fitxer parcial, fora de cobertura, error, canvi ràpid d'ubicació, retorn tardà, manual, LP desactivada | Zero «dataset» fictici; no salt cap a Bortle 1 real; cancel·lació/revisions i procedència correctes. |
| Rendiment | Mesurar P50/P95 per estimació geogràfica i sobre canvi de ubicació, ús RAM/IO, registre de recursos, comptadors de bridge i GPU | Pressupostos declarats respecte al baseline mesurat, sense rerecàrrega Gaia i sense càlcul per frame/càmera. |

**Escenaris de camp recomanats:** ciutat densa; perifèria; observatori rural afectat per una gran ciutat distant; camp aïllat; muntanya amb valls il·luminades; costa/illes; regió de cobertura VIIRS fronterera; transició LED; nit clara amb SQM de control. Les mesures de calibratge s'han de documentar amb data, lluna/crepuscle, altitud, estació i calibratge instrumental.

**Criteri de tancament:** estimació verificable, font i incertesa evidents, absència de fallback disfressat, paritat de visibilitat renderer/picker, regressions del Pas 7 i del 19 superades, i dades/model/ciència auditables. Aquest estudi **no demostra** cap d'aquests criteris com a complert.

## 9. Decisions, riscos i qüestions obertes

1. **Decidit:** VIIRS és l'única capa geogràfica de radiància al runtime V1; no hi ha biblioteca C ni cúpules.
2. **Decidit:** m_lim i paràmetres físics del cel són les dades operatives; Bortle és una representació pública derivada i ordinal.
3. **Decidit:** no s'elimina Kasten–Young, el crepuscle, el DEM, els controls manuals ni els recursos estel·lars retinguts.
4. **Pendent abans de programar:** triar i validar el producte VNL concret i la política de dades no disponibles, confirmar llicència del fitxer i la descàrrega/comprovació real.
5. **Pendent abans d'anunciar Bortle automàtic:** mostres SQM/CCD, índex de propagació espacial, calibratge amb incertesa i transformació de banda fotomètrica.
6. **Pendent de verificació tècnica:** política de clamp d'altura sota horitzó matemàtic, llindar shader/picking, estat de llicència «Open Data», efectes sobre NGC/Via Làctia i plans de prova per capes.
7. **Pendent posterior i separat:** skyglow angular i cúpula nativa, meteocondicions en temps real i espectre complet de lluminàries. La no implementació és una decisió d'abast, no una funcionalitat parcial.

## 10. Bibliografia i fonts primàries consultades

- Earth Observation Group, Colorado School of Mines. [VIIRS Nighttime Lights, Annual VNL V2, especificacions, versions i avís de llicències](https://eogdata.mines.edu/products/vnl/).
- EOG. [Document de llicències CC dels productes](https://eogdata.mines.edu/files/EOG_products_CC_License.pdf). **La pàgina de productes afirma «molts» sota CC BY 4.0; cal verificar l'abast exacte al producte seleccionat.**
- Elvidge, C. D. et al. (2021). [Annual time series of global VIIRS nighttime lights derived from monthly averages: 2012 to 2019](https://doi.org/10.3390/rs13050922).
- Falchi, F. et al. (2016). [The new world atlas of artificial night sky brightness](https://doi.org/10.1126/sciadv.1600377). Propagació espacial de VIIRS i calibratge amb mesures terrestres.
- Bará, S. et al. (2021). [A linear systems approach to protect the night sky: implications for current and future regulations](https://doi.org/10.1098/rsos.201501). Nucli espacial i contribucions d'emissors.
- Duriscoe, D. et al. (2018). [A simplified model of all-sky artificial sky glow derived from VIIRS Day/Night band data](https://repository.library.noaa.gov/view/noaa/21007). Exemple de model simplificat calibrat; **no és el motor previst ara**.
- Bortle, J. E. (2001). [Gauging Light Pollution: The Bortle Dark-Sky Scale, Sky & Telescope](https://skyandtelescope.org/astronomy-resources/light-pollution-and-astronomy-the-bortle-dark-sky-scale/). Escala qualitativa de nou classes.
- Kasten, F. i Young, A. T. (1989). [Revised optical air mass tables and approximation formula](https://doi.org/10.1364/AO.28.004735).
- Crumey, A. (2014). [Human contrast threshold and astronomical visibility](https://academic.oup.com/mnras/article/442/3/2600/1052389). Visibilitat perceptiva de fonts puntuals/extenses.
- ESA Gaia DR3 Documentation, CU5. [Photometric relationships with other photometric systems](https://gea.esac.esa.int/archive/documentation/GDR3/Data_processing/chap_cu5pho/cu5pho_sec_photSystem/cu5pho_ssec_photRelations.html). Rang i transformacions G↔V.
- Kyba i altres (2023). [How to measure light pollution—A systematic review of methods and applications](https://doi.org/10.1016/j.scs.2023.104465). Límits espectrals de DNB i SQM.

**Abast de la verificació:** s'han comprovat les fonts web i el codi textual de la branca. No s'han auditat experimentalment el fitxer geogràfic de diversos gigabytes, les observacions originals dels articles ni el contingut específic del PDF de llicències amb una validació documental completa. La llicència exacta i l'URL de descàrrega es mantenen marcades com a pendents de verificació abans de distribució.
