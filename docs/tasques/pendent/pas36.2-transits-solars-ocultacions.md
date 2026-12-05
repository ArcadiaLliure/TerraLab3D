# Pas 36.2 — Trànsits davant del Sol i ocultacions lunars

> **Estat:** pendent. **Estat funcional:** observable (nucli i directori); homologació ampliada pendent. **Origen:** correcció d'abast acordada amb Manel. **Abast vigent:** circumstàncies locals a Efemèrides, amb filtre de llum específic per a les ocultacions.

## Descripció funcional

A **Cel → Efemèrides → Més…**, afegeix els tipus **Trànsit solar** (Mercuri o Venus davant del disc solar) i **Ocultació lunar** (la Lluna davant d'un planeta o d'una estrella brillant del catàleg disponible). Mostra els contactes calculats, si cadascun és visible des de la ubicació triada i els trams no tapats pel relleu del pas 22. Una ocultació pot tenir només la desaparició o la reaparició visible. El dia no descarta els trànsits solars. Les ocultacions lunars només es recomanen si hi ha algun tram amb prou contrast solar estimat per a tots dos actors. Durant el crepuscle es compara la magnitud V del catàleg o calculada amb l'extinció per altura i la penalització solar; al crepuscle civil la recomanació es limita a la Lluna, Venus i Júpiter quan són prou brillants i allunyats del Sol. Amb el Sol per sota de −18°, la llum solar ja no retalla els trams. **Inclou ocultacions lunars sense contrast verificat**, només a **Més…**, permet consultar-ne la geometria i els trams diürns amb l'avís corresponent. No es garanteix observabilitat: no s'incorporen núvols, llum lunar, contaminació lumínica o instrument a aquest filtre solar. Les targetes porten al primer contacte visible o, si no n'hi ha cap, a un instant dins del tram visible, i centren l'esdeveniment.

El trànsit pel meridià del [pas 36.1](pas36.1-transits-meridia.md) és un fenomen diferent. Els eclipsis solars (Lluna davant del Sol) es mantenen al [pas 35](pas35-pestanya-eclipsis.md).

## Fonts a consultar

- [NASA/GSFC, catàleg de trànsits de Mercuri](https://eclipse.gsfc.nasa.gov/transit/catalog/MercuryCatalog.html) i [catàleg de Venus](https://eclipse.gsfc.nasa.gov/transit/catalog/VenusCatalog.html): consultats per identificar casos de referència; les hores publicades són geocèntriques i no s'han d'usar com a contactes locals.
- [British Astronomical Association, ocultació de Saturn del 21 d'agost de 2024](https://britastro.org/2024/observers-challenge-a-lunar-occultation-of-saturn-on-2024-august-21): consultada com a referència de prediccions locals; contrast numèric pendent.
- [IOTA-ES, ocultacions lunars de planetes](https://www.iota-es.de/moon/moon_occ_plan.html): catàleg de prediccions i enllaços consultats, sense importar dades externes.

## Objectiu

Predir passos davant d'un disc, no sols aproximacions, des de coordenades i altura concretes. Distingir el fenomen geomètric, la visibilitat amb el relleu i les limitacions de cobertura. Evitar que una finestra curta faci aparentar que no hi haurà cap trànsit solar: el tipus solar permet consultar, en demanda, fins a vint anys dins de la cobertura dels nuclis. Les ocultacions lunars mantenen la finestra normal del directori, amb càlcul paginat i acotat. Aquesta primera versió usa el SIMBAD local fins a magnitud V 6,5 i les seves coordenades de catàleg, sense modelar moviments propis, el limbe lunar irregular ni els anells de Saturn.

## Dependències

**Depèn de:**
- [Pas 22 — Trajectòries i visibilitat sobre l'horitzó real](../completat/pas22-trajectories-visibilitat.md).
- [Pas 32 — Motor general d'efemèrides](pas32-motor-efemerides.md).
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md).

**En depenen:**
- [Pas 38 — Homologació final](pas38-homologacio-final.md).

## Codi existent a reutilitzar

- **Repositori actual:** [posicions aparents](../../../backend/src/terralab3d/application/observable_positions.py), [descoberta automàtica](../../../backend/src/terralab3d/application/automatic_ephemerides.py), [esdeveniments per parella](../../../backend/src/terralab3d/application/ephemeris_events.py), [perfil d'horitzó](../../../backend/src/terralab3d/application/apparent_trajectory.py) i [refinament temporal](../../../backend/src/terralab3d/domain/eclipses/temporal.py). La descoberta actual presenta solapaments al mínim angular; no prendre'n l'etiqueta com a substitut dels contactes.
- **Interfície:** [contractes d'efemèrides](../../../frontend/src/contracts/ephemeris_query_contracts.ts) i [finestra compartida](../../../frontend/src/view/ui/components/SkyDiscovery.ts).
- **Projectes de referència:** només contrast científic amb les fonts citades; sense copiar codi ni redistribuir catàlegs.

## Flux tècnic

1. Rebre observador, perfil i revisió, interval UTC, tipus i filtres del directori. Per al Sol, cercar finestres candidates al voltant de les conjuncions inferiors dins de la cobertura, sense mostrejar vint anys a alta freqüència. Per a la Lluna, creuar planetes i cercar estrelles candidates amb un índex angular al llarg de la trajectòria, no tot el catàleg per mostra.
2. Amb geometria aparent topocèntrica, comprovar l'ordre davant/darrere i refinar els instants en què la separació creua la suma dels radis aparents i, quan correspongui, el valor absolut de la diferència. Una estrella puntual té desaparició i reaparició; un planeta estès pot tenir contactes externs i interns. Projectar l’estrella i la Lluna en el mateix ordre d’eixos locals (est, amunt, nord), i usar directament el raig de l’estrella puntual al comprovar l’horitzó. Modelar el limbe lunar circular en aquesta fase i marcar com a aproximats els rasant; no etiquetar una aproximació sense contacte com a ocultació.
3. Retallar la finestra geomètrica amb el perfil d'horitzó del pas 22 i classificar els contactes segons la direcció aparent del punt de contacte, sense substituir-la per l'altura del centre. No descartar un esdeveniment amb màxim tapat si encara té un tram visible. Si el relleu és actiu, excloure direccions sense perfil DEM verificable i indicar aquesta limitació. Fora de la vista amb relleu, identificar el recurs alternatiu astronòmic. Per defecte, intersectar els trams lliures de relleu amb els instants amb prou contrast solar estimat abans d'ordenar o paginar. A **Més…**, el filtre explícit recupera també els trams amb contrast no verificat; no afecta els trànsits solars.
4. Retornar tipus, protagonistes, contactes etiquetats en UTC, trams visibles, context de llum, procedència i cobertura. Mantenir l'ordre cronològic i deduplicar amb les aproximacions ja detectades. Destacar els pròxims esdeveniments visibles dins la finestra ordinària i mantenir els filtres només a **Més…**. En targetes solars, advertir que mirar el Sol requereix protecció solar homologada adequada a l'instrument.

## Errors, cancel·lació i recursos

Distingir «cap fenomen visible» de cobertura parcial o absent. Cancel·lar per canvi d'observador, perfil, dates o tancament; descartar respostes obsoletes. Fer la cerca en lots fora del render i reutilitzar només geometria que no depengui del perfil actual del terreny. No afegir dependències externes en temps d'execució.

## Tasques

- [x] Detectar trànsits solars i ocultacions lunars; refinar contactes i validar l'ordre de profunditat.
- [x] Reutilitzar l'horitzó del pas 22 per etiquetar contactes i trams, inclosos els diürns.
- [x] Integrar tipus, targetes, filtres i salt temporal al directori existent.
- [x] Documentar cobertura, límits del limbe simplificat i advertiment solar.

## Criteri de sortida

S'obté un trànsit de Mercuri de referència durant el dia i una ocultació lunar de planeta, amb contactes i salts reproduïbles. Una carena que en tapi només la primera part conserva la resta de l'esdeveniment; si ho tapa tot, el fenomen no es recomana. Una alineació sense solapament no s'etiqueta com a ocultació, ni es duplica un eclipsi solar.

## Proves i evidències obligatòries

- [x] Registrar l'ocultació local de Saturn (Greenwich 2024) i el contrast preliminar de Mercuri (2019) i Venus (2012) contra els catàlegs geocèntrics. [Valors i toleràncies](../../evidencies/pas36.2/validacio-transits-ocultacions.md#contactes-de-contrast).
- [ ] Verificar els contactes geocèntrics en el mateix marc de referència i contrastar separadament els contactes solars per observador amb una font local equivalent.
- [x] Provar una ocultació d'estrella, un rasant, una conjunció sense contacte, profunditat invertida, absència de cobertura i deduplicació als límits de lots.
- [x] Provar dia i nit, dos observadors amb circumstàncies diferents, carena sintètica parcial/total, sector sense DEM i cancel·lació.
- [x] Verificar amb el backend real i Chromium les targetes, els filtres, l'advertiment solar i el salt a data. Desar resultats, temps de consulta i captures reproduïbles a `docs/evidencies/pas36.2/`.

**Resultats verificats:** [contrast SPICE, comprovació del relleu sintètic i recorregut en Chromium](../../evidencies/pas36.2/validacio-transits-ocultacions.md). El [cas de regressió 51 Piscium](../../evidencies/pas36.2/validacio-transits-ocultacions.md#regressió-51-piscium) valida que una ocultació sota l'horitzó no es recomani. El [cas de regressió de la línia de temps](../../evidencies/pas36.2/validacio-transits-ocultacions.md#regressió-de-la-línia-de-temps) cobreix els salts llargs de la Lluna després de centrar una ocultació. Resta l’homologació amb relleu real.

## Fora d'abast

Trànsits pel meridià, ISS i satèl·lits artificials, trànsits de satèl·lits naturals i d'ombres sobre altres planetes, ocultacions per asteroides, relleu del limbe lunar i predicció de detectabilitat per lluentor o meteorologia.

## Instrucció per a Codex

Extreu o reutilitza la geometria existent del pas 32 abans d'afegir cap càlcul nou. Implementa primer candidats i contactes amb proves de referència, després reutilitza l'horitzó del pas 22 i integra els nous tipus al directori del pas 33. No apliquis el filtre de llum als trànsits solars ni afegeixis un camí de render paral·lel. No marquis la fita com a completada fins que la ruta real i les proves obligatòries estiguin verificades.

## Treball pendent

- [ ] Repetir la visibilitat amb DEM real i el catàleg estel·lar instal·lat.
