# Pas 5.1 — Catàleg estel·lar SIMBAD, integritat astromètrica i fotometria visual

> **Estat:** pendent. **Estat funcional:** parcial. **Origen:** correcció transversal del Pas 5 detectada durant l'observació d'Orió. **Abast vigent:** catàlegs locals SIMBAD, Gaia o Combinat seleccionables i homologació de la integritat astromètrica, fotomètrica i visual del camp estel·lar.

**Aclariment vigent del propietari, 1 de desembre de 2026:** el desplegable ha d'oferir SIMBAD, Gaia i Combinat, amb Baixar a les files SIMBAD i Gaia. L'arrencada selecciona Combinat quan tots dos catàlegs locals són vàlids, SIMBAD si només hi ha SIMBAD i Gaia si només hi ha Gaia; sense cap font, el camp queda buit. Aquesta ordre substitueix la política exclusiva del 30 de novembre, conservada a les evidències històriques. Una tria manual persisteix durant la sessió del servidor i les recàrregues del navegador; reiniciar el servidor restableix la selecció automàtica. La visió adaptativa amb zoom es recull com a [proposta per madurar](../idees-per-madurar/visio-adaptativa-estrelles.md), sense implementar-la en aquesta fita.

## Descripció funcional

TerraLab3D representa fonts astronòmiques reals del catàleg local escollit, amb identitat i procedència verificables. Des de les ordres de l'1 de desembre de 2026, les magnituds màximes de descàrrega SIMBAD (Johnson V) i Gaia (G) són configurables al gestor, amb adquisició asíncrona per lots, represa i ampliació incremental. La biblioteca real SIMBAD verificada arriba a V ≤ 8: 40.811 registres i 40.416 fonts residents. La biblioteca Gaia conté 43.701.261 registres declarats fins a G=15: 62.723 al general històric i 43.638.538 en 2.592 tesel·les existents. Combinat té 62.943 fonts generals després de reconciliar i carrega profunditat local segons el camp observat. La política de sistemes múltiples evita sumar la fotometria integrada del sistema i els seus components com a fonts independents.

L'usuari pot observar, cercar, seleccionar, centrar i seguir les estrelles amb les eines existents. El panell «Camp estel·lar» indica la font efectiva, la cobertura i les degradacions. L'inspector diferencia les magnituds segons la banda i identifica les estimacions quan escau. No hi ha consultes remotes per frame, moviment de càmera o tick temporal.

La incidència d'Orió és un cas de regressió, no una excepció visual: la solució ha de beneficiar totes les constel·lacions i preservar l'extinció atmosfèrica, el contrast del cel, la contaminació lumínica, l'oclusió pel relleu i els modes òptics. No es força la visibilitat d'una estrella concreta per fer recognoscible una figura.

## Context i diagnòstic inicial

La inspecció de `main` ha identificat els problemes següents, que cal tornar a comprovar contra el commit d'origen abans d'implementar:

| Component | Deficiència observada | Conseqüència |
|---|---|---|
| `tools/generate_fallback_catalog.py` | Genera 8.900 estrelles procedimentals amb coordenades, magnituds i colors aleatoris, a més d'una llista manual d'estrelles brillants. | El fallback no representa íntegrament el cel real. |
| Llista `BRIGHT_STARS` del mateix generador | Entrades amb coordenades i magnituds aparentment incorrectes, especialment Alnilam i Saiph. | Astrometria i geometria de constel·lacions incorrectes. |
| `_merge_bright_supplement()` de `star_catalog_adapter.py` | Només incorpora entrades de reserva amb magnitud inferior a la mínima global de Gaia. | Confusió entre magnitud mínima i completesa; una font brillant absent de Gaia pot no ser incorporada. |
| `StarFieldRenderer.syncCatalogueVisibility()` | Oculta `stars:fallback` quan existeix `stars:general`. | La política s'ha de revisar si es manté un recurs complementari separat. |
| `StarBatch` i pipeline de magnituds | Camp genèric `mag`; conversió visual aproximada per a Gaia condicionada pel color i l'identificador. | Cal separar explícitament bandes, procedència i estimacions. |
| `starShader.ts` | Resposta perceptiva comprimida i crides a `smoothstep` amb vores invertides. | La jerarquia visual necessita homologació; les vores invertides produeixen comportament no definit per GLSL. |

El criteri actual de suplementació, `fb_mags < min(gaia_mags) - 1e-4`, no és una prova de completesa. S'ha de substituir per reconciliació d'identitats i qualitat de dades. A més, les magnituds de les dues fonts no són necessàriament de la mateixa banda.

La captura de la incidència no permet certificar individualment quines estrelles falten al catàleg local. Cal distingir absència de la font, exclusió durant l'adquisició, errors de reconciliació, posició errònia, visibilitat física i problemes de GPU. No es considera confirmada la causa concreta fins a disposar de traçabilitat de punta a punta.

## Fonts a consultar

- [SIMBAD Astronomical Database — CDS](https://simbad.cds.unistra.fr/simbad/): font principal; revisar condicions d'ús i citació oficial.
- [SIMBAD TAP](https://simbad.cds.unistra.fr/simbad/sim-tap/): esquema ADQL, adquisició i límits del servei.
- [Open Data Commons Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/): abast, atribució, bases derivades, bases col·lectives i obres produïdes.
- [Wenger et al. (2000), The SIMBAD astronomical database](https://doi.org/10.1051/aas:2000332): referència bibliogràfica.
- [Documentació Astroquery/SIMBAD](https://astroquery.readthedocs.io/en/latest/simbad/simbad.html): consulta auxiliar; no implica incorporar una nova dependència.
- [Gaia DR3 — documentació de la missió](https://www.cosmos.esa.int/web/gaia/dr3): bandes fotomètriques, astrometria, limitacions i completesa.
- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle de comportament, només en lectura. Consultar els fitxers concrets enllaçats al Pas 5 i fixar-ne els permalinks en caracteritzar la migració.
- [Normes d'arquitectura i execució](../../normes-arquitectura.md), especialment l'ADR 0005 i les fronteres Python/TypeScript.

L'existència d'una referència en aquesta llista no acredita per si sola una llicència, completesa o autorització de redistribució. Registrar les fonts efectivament consultades, data, versió, resultats i qüestions obertes.

## Objectiu

Lliurar una vertical funcional de punta a punta que garanteixi:

1. Un catàleg base estel·lar real, local i verificable, independent de la disponibilitat de Gaia durant la sessió.
2. La supressió de les fonts procedimentals de totes les rutes de producció.
3. La selecció SIMBAD/Gaia/Combinat coherent en el camp visible, picking i observació instrumental, amb disponibilitat real i reconciliació del mode combinat.
4. La diferenciació de la fotometria per bandes i la coherència entre representació, visibilitat, picking i inspecció.
5. La conservació dels contractes de recursos persistents, del rendiment i de les funcionalitats existents.
6. La traçabilitat jurídica de les dades i les atribucions explícites al `README.md` principal.
7. Evidències científiques, visuals i de rendiment reproduïbles.

## Dependències

**Depèn de:**

- [Pas 5 — Camp estel·lar Gaia real, fallback i buffers persistents](../completat/pas5.md).
- [Pas 6 — Picking estel·lar precís](../completat/pas6.md).
- [Pas 7 — Cel, atmosfera, contaminació lumínica i Bortle](../completat/pas7.md).
- [Pas 12 — Cerca astronòmica, focus i seguiment](../completat/pas12.md).
- [Pas 13 — Picking real, hover, selecció i inspecció](../completat/pas13.md).
- [Pas 19 — Modes d'observació](../completat/pas19-modes-optics.md).
- [Pas 23 — Constel·lacions IAU](../completat/pas23-constellacions.md).
- [Subfita 7.4 — Estimació VIIRS i contrast estel·lar](../completat/estimacio-viirs-contrast-estel-lar.md).
- Capacitats ja existents del [Pas 24 — Catàleg de recursos](pas24-cataleg-recursos-descarregues.md), només si són necessàries per al model d'adquisició adoptat. No exigeix completar tot el Pas 24.

**En depenen:**
- [Pas 19.1 — Apilat fotogràfic i realisme instrumental](../completat/pas19.1-apilat-fotografic.md).

Passos que consumeixen el catàleg o la seva identitat.

- [Pas 25 — Gestor de capes Cel/Terra](pas25-gestor-capes.md).
- [Pas 30 — Plate solving i comparador foto/simulació](pas30-plate-solving.md).
- [Pas 31 — El millor d'aquesta nit](pas31-millor-nit-planificador.md).
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md).
- [Pas 38 — Homologació final](pas38-homologacio-final.md).
- Regressions dels passos 5, 6, 7, 10, 12, 13, 14, 15, 19, 21, 22 i 23 segons els contractes afectats.

## Codi existent a reutilitzar

Mapa inicial, subjecte a verificació del repositori i de l'oracle. No implica crear un segon component si el vigent es pot adaptar.

| Element | Classificació | Destinació / actuació |
|---|---|---|
| [`generate_fallback_catalog.py`](https://github.com/ArcadiaLliure/TerraLab3D/blob/cd816278483970dff98cecf7eb6f9eba8cc46054/tools/generate_fallback_catalog.py) | `REWRITE` / `DISCARD` | Retirar el generador sintètic de producció i substituir-lo per un procés reproduïble de dades reals. |
| [`fallback_catalog.npz`](https://github.com/ArcadiaLliure/TerraLab3D/blob/cd816278483970dff98cecf7eb6f9eba8cc46054/backend/src/terralab3d/data/fallback_catalog.npz) | `REWRITE` | Substituir el dataset sintètic pel nou snapshot validat. |
| Adquisició SIMBAD | `NEW` | Generador a `tools/` i adaptador d'infraestructura quan sigui necessari. |
| [`star_catalog_adapter.py`](../../../backend/src/terralab3d/infrastructure/adapters/star_catalog_adapter.py) | `ADAPT` | Lectura de catàlegs, retirada de `_merge_bright_supplement()` i integració amb la política de reconciliació. |
| [`catalogs.py`](../../../backend/src/terralab3d/application/ports/catalogs.py) | `ADAPT` | Contractes mínims del port estel·lar. |
| [`domain/stars/`](../../../backend/src/terralab3d/domain/stars/) | `ADAPT` | Identitat, qualitat, fotometria i càlculs purs. |
| [`StarCoordinator`](../../../backend/src/terralab3d/application/star_coordinator.py) | `ADAPT` | Catàleg resident, recursos versionats, coordinació i estat. |
| [`gaia_acquirer.py`](../../../backend/src/terralab3d/infrastructure/resources/gaia_acquirer.py) | `REUSE` / `ADAPT` | Patrons TAP, verificació i publicació atòmica. Preservar la funcionalitat Gaia. |
| [`iau_star_names.py`](../../../backend/src/terralab3d/infrastructure/adapters/iau_star_names.py) | `REUSE` / `ADAPT` | Nomenclatura i identificacions; no convertir-lo automàticament en font fotomètrica nova. |
| [`star_pick_resolver.py`](../../../backend/src/terralab3d/application/star_pick_resolver.py) | `ADAPT` | Resolució autoritativa de les noves identitats. |
| [`search_coordinator.py`](../../../backend/src/terralab3d/application/search_coordinator.py) | `ADAPT` | Cerca coherent amb les fonts residents. |
| [`StarFieldRenderer.ts`](../../../frontend/src/view/three/StarFieldRenderer.ts) | `ADAPT` | Recursos GPU persistents i visibilitat del suplement. |
| [`starShader.ts`](../../../frontend/src/view/three/shaders/starShader.ts) | `ADAPT` | Correcció GLSL i homologació perceptiva. |
| [`starVisualParams.ts`](../../../frontend/src/view/three/shaders/starVisualParams.ts) | `ADAPT` | Mida de punt i paritat amb picking. |
| [`StarVisibilityEvaluator.ts`](../../../frontend/src/view/three/picking/StarVisibilityEvaluator.ts) | `ADAPT` | Paritat CPU/GPU, banda visual i llindars. |
| [`StarPickProvider.ts`](../../../frontend/src/view/three/picking/StarPickProvider.ts) | `ADAPT` | Picking, identitat i mida visual. |
| [`StarSpatialIndex.ts`](../../../frontend/src/view/three/picking/StarSpatialIndex.ts) | `REUSE` | Índex de picking; no traslladar-hi la reconciliació científica. |
| [`infrastructure/resources/`](../../../backend/src/terralab3d/infrastructure/resources/) | `REUSE` | Gestor de descàrregues i instal·lació, si escau. |
| [`domain/sky_background/`](../../../backend/src/terralab3d/domain/sky_background/) | `REUSE` | Visibilitat atmosfèrica i ambient; regressions. |
| [`constellation_coordinator.py`](../../../backend/src/terralab3d/application/constellation_coordinator.py) | `REUSE` / `ADAPT` | Compatibilitat de referències persistents. |

## Flux tècnic

```mermaid
flowchart TD
    S[SIMBAD TAP] --> A[Adquisició i validació offline]
    A --> C[Snapshot SIMBAD i manifest]
    G[Gaia local i tessel·les profundes] --> R[Selecció i reconciliació en domini / aplicació]
    C --> R
    N[IAU-CSN: nomenclatura] --> R
    R --> B[Catàleg resident amb procedència]
    B --> P[Recursos binaris versionats]
    P --> W[Bridge existent]
    W --> T[Three.js: render i picking]
    T --> I[Inspecció / focus / seguiment]
```

Els datasets persistents de SIMBAD i Gaia es mantenen separats. La política pura de domini tria la font disponible i l'aplicació coordina els canvis explícits. Combinat reconcilia identificadors i astrometria; els modes individuals no incorporen dades de l'altre catàleg. La selecció s'efectua quan canvia una versió de catàleg, no per frame. Els adaptadors fan I/O i l'escena publica recursos neutrals binaris. Cada canvi invalida la profunditat i el picking obsolets. Gaia i Combinat consulten les tesel·les profundes Gaia locals; SIMBAD sol consulta el seu índex local. La combinació de SIMBAD més profund que V=8 amb Gaia requereix homologació posterior. El renderer no consulta serveis astronòmics ni decideix la identitat física de les fonts.

### 1. Auditoria de llicències i procedència

Abans de publicar un snapshot o incorporar-lo al repositori, verificar que la llicència ODbL anunciada per SIMBAD cobreix l'extracció i l'ús comercial de les dades concretes seleccionades. Revisar també la procedència de les mesures i els drets sobre continguts individuals de tercers. No confondre la llicència de la base de dades amb la del programari, ni una declaració general amb una autorització de tots els camps.

Determinar si el snapshot normalitzat o qualsevol resultat combinat és una base derivada, una base col·lectiva o una obra produïda segons les condicions aplicables, i complir les obligacions corresponents. La separació física dels fitxers o la descàrrega a petició no substitueixen aquesta comprovació.

L'autorització comercial de Gaia és una gestió separada del propietari del projecte. No pressuposa una autorització concedida ni obliga a retirar la funcionalitat existent. No publicar dades Gaia o combinades noves que requereixin una autorització encara no disponible. No incorporar Hipparcos, Tycho, Yale BSC, HYG o altres fonts com a dependències noves sense verificar-ne els drets.

Si hi ha incertesa jurídica material, completar el codi i les proves que siguin permeses, preservar els resultats tècnics i marcar explícitament el bloqueig de redistribució. No certificar com a complet un paquet de producció que no es pugui distribuir legalment.

### 2. Adquisició i auditoria de cobertura SIMBAD

SIMBAD és una base bibliogràfica i d'identificació heterogènia, no un catàleg observacional homogeni amb completesa garantida. Verificar empíricament el conjunt resultant.

El snapshot inicial cobria Johnson V ≤ 6,5. L'ordre de l'1 de desembre amplia l'objectiu a una magnitud V màxima configurable, incloent-hi totes les fonts disponibles més brillants i descarregant només els intervals pendents. La primera adquisició real ampliada arriba a V ≤ 8; les magnituds superiors i els volums grans requereixen homologació específica. Avaluar separadament els intervals V ≤ 2,5, 2,5 < V ≤ 4, 4 < V ≤ 6,5 i 6,5 < V ≤ 8. No confondre aquest tall V amb el tall G < 8 del catàleg Gaia històric.

- Inspeccionar `TAP_SCHEMA.tables`, `TAP_SCHEMA.columns`, relacions i tipus reals abans de fixar l'ADQL.
- Verificar la semàntica de `basic`, `ident`, `allfluxes`, `flux`, `otypedef` i relacions de sistemes múltiples segons l'esquema vigent.
- Incloure les subclasses estel·lars pertinents (variables, binàries, supergegants, etc.), excloure objectes no estel·lars i justificar la política per a sistemes i components. No aplicar únicament `otype = 'Star'` ni un patró textual arbitrari.
- Adquirir posició, fotometria, identificadors i metadades necessàries; evitar camps sense ús definit.
- Fer consultes agrupades; emprar TAP asíncron o particions deterministes si el volum ho requereix. Respectar les polítiques del servei.
- Verificar estats TAP, `QUERY_STATUS=OVERFLOW`, `MAXREC`, cardinalitat, duplicats per joins, recompte per partició i coherència de l'esquema. Una resposta HTTP 200 no acredita completesa.
- Aplicar temps límit, reintents limitats amb backoff, cancel·lació, límits de bytes/les files i verificació abans de publicar. No repetir descàrregues a cada arrencada.

Exemple únicament de descobriment, no consulta de producció (verificar prèviament el nom i semàntica dels camps):

```sql
SELECT TOP 100 b.oid, b.main_id, b.ra, b.dec, b.otype,
               b.sp_type, f.B, f.V
FROM basic AS b
JOIN allfluxes AS f ON b.oid = f.oidref
WHERE f.V <= 6.5
ORDER BY f.V
```

Generar un informe global i per regions celestes (partició d'àrea comparable), per intervals de magnitud, estrelles de referència, tipus, fonts sense V o color, ambigüitats i exclusions. Comparar amb una referència independent legalment utilitzable per a la validació, quan estigui disponible. Informar explícitament les mancances i no presentar un recompte com a prova de completesa absoluta.

### 3. Snapshot local, manifest i empaquetament

Crear un regenerador reproduïble, preferentment `tools/generate_simbad_star_catalog.py`, que admeti adquisició o reprocessament d'un snapshot autoritzat, validació, normalització, ordenació canònica i informe de cobertura. Prioritzar NPZ o un format compacte ja adoptat. No emprar pickle ni serialitzar objectes Python arbitraris. Conservar els originals i checksums quan sigui legalment possible.

El manifest versionat ha de declarar font, endpoint, data de consulta, ADQL efectiu i particions, versió del processador i esquema, llicència, procedència, unitats, marc, èpoques, recompte, cobertura, intervals de magnitud, exclusions, limitacions i SHA-256. Distingir hash canònic de contingut i hash de contenidor si aquest introdueix metadades no deterministes.

Aplicar l'ADR 0005: si el dataset és petit, obligatori, versionat amb el producte, sense variants elegibles i redistribuïble, empaquetar-lo amb manifest i port read-only, fora del gestor de descàrregues. Si no compleix tots els criteris, reutilitzar el gestor central del Pas 24. No crear un gestor paral·lel ni anticipar el Pas 25. En ambdós casos, el mode normal funciona amb dades locals.

Publicar atòmicament després de la verificació. Una versió parcial, truncada o corrupta mai substitueix la versió vàlida anterior. La recuperació no desencadena una descàrrega massiva implícita.

### 4. Contractes i identitat estel·lar

Evolucionar `StarCatalogPort`, `StarBatch`, resolució de picking i contractes binaris només quan sigui necessari. Els camps conceptuals següents no impliquen transportar-los tots a la GPU:

| Dada | Semàntica / tractament |
|---|---|
| Identitat | Namespace + identificador canònic estable; `main_id` i àlies separats de la clau. Verificar estabilitat dels identificadors SIMBAD abans d'adoptar-los. |
| Astrometria | RA/Dec ICRS en graus, època de referència, moviment propi RA*cos(Dec)/Dec, paral·laxi i incerteses quan siguin disponibles. |
| Fotometria | Johnson V/B i Gaia G/BP−RP explícits; B−V separat; banda, qualitat, origen i indicador d'estimació. |
| Tipus i color | Tipus astronòmic, espectral i metadades útils per a la política de color i sistemes múltiples. |
| Identificacions creuades | Gaia DR3, HIP, HD, HR, designacions i altres identificadors verificats; no són tots equivalents. |
| Procedència | Font i, quan sigui possible, referència de les mesures. Conservar dades absents com a absents. |

No convertir `source_id` Gaia de 64 bits a float ni a `Number` de JavaScript si pot perdre precisió. Mantenir `catalogIndex` com a `Uint32Array` intern de picking, separat de la identitat persistent. Utilitzar un namespace explícit; no deduir la font només del signe d'un identificador. La metadata extensa queda al backend o a un índex local, fora del buffer GPU.

### 5. Reconciliació SIMBAD–Gaia

Aquesta política s'aplica al mode Combinat. Els modes SIMBAD i Gaia mantenen les seves fonts separades.

Retirar la suplementació per `min_gaia_mag`. Aplicar una política jeràrquica i determinista:

1. **Identificadors verificats:** coincidència de Gaia DR3 source ID i altres relacions inequívocament documentades. HIP/HD/HR no impliquen sempre correspondència un-a-un; verificar sistemes i components. No fusionar per nom visible.
2. **Coincidència astromètrica:** portar les posicions al mateix marc i època quan les dades ho permetin; considerar moviment propi, incerteses i separació angular esfèrica. Utilitzar un índex espacial eficaç; tractar correctament RA 0/360 i pols. Establir llindars i toleràncies a partir de qualitat i fixtures, no d'una distància arbitrària universal.
3. **Ambigüitats:** considerar la resolució diferent dels sistemes múltiples. Si una magnitud és integrada i Gaia resol components, no sumar simultàniament sistema i components com a flux independent. Preservar identitats, registrar decisions i aplicar una política conservadora per als casos no resolts; no implementar òrbites binàries en aquest pas.
4. **Suplementació:** incorporar les fonts vàlides de SIMBAD sense correspondència fiable segons la política de cobertura. No emprar la magnitud mínima global de Gaia. Conservar la profunditat Gaia i la política de tiles, deduplicant també solapaments amb fonts profundes quan correspongui.
5. **Precedència:** definir per camp i qualitat, no per una prioritat cega del catàleg. Una V mesurada adequada és preferible a una estimació de V; una posició de més qualitat pot procedir d'una altra font, sempre que es preservi la procedència.

Registrar recomptes de coincidències explícites, astromètriques, suplements, exclusions i ambigüitats. Les decisions científiques viuen al domini; l'aplicació coordina; l'adaptador no assumeix la política de producte.

### 6. Fotometria i color

Model vigent de representació: [continu espectral i validació independent de color](../../evidencies/pas19.1/color/README.md), desenvolupat a `apilat-fotografic`. Substitueix la paleta manual Gaia i l'aproximació de tres longituds d'ona de B−V, sense modificar magnituds, índexs ni procedència. És una aproximació de cromaticitat, no la resposta calibrada d'una càmera; l'homologació completa d'aquest apartat continua oberta.

- Auditar cada ús de `mag`: adquisició, ordenació, filtres durs, visibilitat, mida visual, profunditat instrumental, cerca, picking i HUD. No reutilitzar un camp sense banda per semàntiques incompatibles.
- Mantenir G i V separades. Per a ull nu, prioritzar V mesurada i de qualitat suficient. Si no existeix, permetre la conversió G→V existent només dins del seu domini publicat i marcar el valor estimat; revisar `visual_contrast_magnitudes()` i les seves hipòtesis.
- La relació de Pogson, `F/F0 = 10^(-0.4*m)`, fonamenta la validació del flux dins una mateixa banda. No imposar una resposta de píxel lineal al flux: el model perceptiu pot comprimir el rang dinàmic i ha de ser documentat i homologat.
- Separar flux, extinció, contrast, llindar de detecció, diàmetre i perfil radial. Mantenir els filtres i la paritat CPU/GPU segons el mode òptic.
- No confondre B−V amb BP−RP. Reutilitzar la conversió BP−RP existent quan sigui vàlida i incorporar una transformació B−V documentada o una altra font de color justificada. Si falta informació, aplicar color neutre explícit de representació, mai inventar índexs de color.
- Considerar la variabilitat de Betelgeuse i altres fonts: les magnituds de snapshot no són prediccions de la brillantor instantània.

### 7. Renderer i visibilitat

Caracteritzar el render actual abans de canviar-lo. Determinar si la manca de contrast o estrelles és atribuïble a les dades, a la visibilitat o a la resposta perceptiva. No compensar una dada errònia fent créixer tots els punts.

Revisar `syncCatalogueVisibility()` per garantir que un recurs general no oculti un suplement legítim. Escollir una estratègia coherent amb el lifecycle: un batch resident reconciliat o recursos separats amb exclusió de duplicats. Preservar la càrrega progressiva i els tiles profunds.

Revisar `starShader.ts`, `starVisualParams.ts`, `starVisibilityConstants.ts`, `StarVisibilityEvaluator.ts` i `StarPickProvider.ts`. Corregir les vores invertides de `smoothstep`: per exemple, `smoothstep(1.0, 0.15, dist)` passa a `1.0 - smoothstep(0.15, 1.0, dist)`. Revisar també els perfils de difracció afectats.

Caracteritzar la compressió actual d'alfa `1 / (1 + 10^(0.4*(m-4.5)))`, el flux integrat del punt, el perfil radial, el blending, la gamma, tone mapping, FOV i DPR. Ajustar únicament quan les evidències ho justifiquin. Preservar el punt circular/PSF suau, evitar discos exagerats i assegurar coherència entre mida visual i radi de picking.

Preservar el model VIIRS/XOCL, Bortle, extinció, crepuscle, contribucions lunars existents i oclusió DEM. No substituir ni anticipar les subfites 7.1-D/E/F. No introduir excepcions de visibilitat per nom d'estrella.

### 8. Cerca, inspecció i documents persistents

La cerca, el focus, el seguiment i el picking han de resoldre la mateixa identitat reconciliada. Mostrar nom i àlies quan existeixin, RA/Dec, magnitud amb banda, font i qualitat/estimació rellevant sense carregar l'HUD. Reutilitzar el cercador i el resolutor existents.

Auditar documents persistents de constel·lacions d'usuari, mesures, seleccions i altres referències estel·lars. No reasignar silenciosament un identificador negatiu del fallback a una estrella nova. Conservar la geometria històrica quan sigui possible i marcar les referències sintètiques com a no resolubles. Si es requereix migració, ha de ser versionada, atòmica, idempotent i no destructiva.

## Errors, cancel·lació i recursos

| Disponibilitat | Comportament observable |
|---|---|
| SIMBAD disponible, Gaia absent | Cel real local fins al límit verificat; cerca/picking/focus/seguiment actius; font i limitacions visibles. |
| SIMBAD i Gaia disponibles | Combinat per defecte, amb selecció manual SIMBAD/Gaia/Combinat; identitats reconciliades i profunditat Gaia local. |
| Gaia disponible, SIMBAD absent/corrupte | Gaia per defecte; oferir la recuperació de SIMBAD al gestor. |
| Cap catàleg vàlid | Error recuperable visible; la resta de l'aplicació continua operativa; cap estrella fictícia. |
| Actualització/cancel·lació/error de xarxa | Mantenir la versió vàlida anterior; descartar temporals i revisions obsoletes; feedback real. |

No fer I/O remot per frame ni bloquejar el render durant la reconciliació. Aplicar correlació, cancel·lació cooperativa, last-request-wins, resync, context loss, restart i shutdown segons el lifecycle existent. Registrar ID, versió, owner, bytes i `dispose()` dels recursos GPU. Mantenir els pressupostos de caché i eviction de tiles. Enviar dades binàries versionades, mai JSON massiu o Base64; els ticks temporals i moviments de càmera només modifiquen transforms/uniforms o deltes necessaris.

## Atribucions i llicències

El lloc obligatori de publicació de les noves atribucions és el [`README.md` principal](../../../README.md), dins la secció d'atribucions existent. No relegar-les al manifest, document del pas, manual o `THIRD-PARTY.md`.

Text de reconeixement que cal contrastar amb les instruccions oficials de SIMBAD:

> This research has made use of the SIMBAD database, operated at CDS, Strasbourg, France.

Afegir la referència Wenger et al. (2000), *The SIMBAD astronomical database*, A&AS 143, 9–22, DOI [10.1051/aas:2000332](https://doi.org/10.1051/aas:2000332), enllaç oficial, entitat responsable, llicència efectivament verificada, finalitat del dataset, transformacions i accés a la base derivada quan sigui exigible. Complir addicionalment els avisos que hagin d'acompanyar les dades redistribuïdes; no eliminar els avisos preexistents. No relicenciar el codi del projecte sota ODbL pel fet d'utilitzar SIMBAD.

## Tasques

- [x] Caracteritzar el commit d'origen, l'oracle i la ruta real del Pas 5; completar el mapa `REUSE`/`EXTRACT`/`ADAPT`/`REWRITE`/`DISCARD`/`NEW` i els permalinks.
- [x] Reproduir la incidència d'Orió i establir les mètriques de base; traçar cada estrella de referència des del catàleg fins al píxel i identificar les causes reals.
- [x] Auditar el contingut binari de reserva, no només el generador, i verificar les coordenades i la fotometria de les entrades afectades.
- [x] Verificar la llicència, drets sobre camps, extracció massiva, atribució i condicions de distribució comercial de SIMBAD i registrar els bloquejos.
- [x] Inspeccionar l'esquema TAP i fixar l'ADQL efectiu, tipus estel·lars, política de sistemes múltiples i particions.
- [x] Implementar adquisició robusta i regenerador reproduïble, validació, checksums i manifest.
- [x] Adquirir un snapshot real autoritzat i auditar la cobertura i la qualitat; justificar el límit de magnitud definitiu.
- [x] Decidir empaquetament o recurs gestionat segons ADR 0005 i implementar la ruta local amb recuperació.
- [x] Eliminar totes les fonts sintètiques de producció i retirar el fallback antic sense trencar documents històrics.
- [x] Adaptar models, ports i identitats; preservar les bandes i metadades de procedència.
- [x] Implementar la reconciliació determinista SIMBAD–Gaia, incloent-hi ambigüitats, sistemes múltiples i solapaments amb tiles profundes.
- [x] Eliminar el llindar global de magnitud mínima i garantir la suplementació per identitat.
- [x] Adaptar `StarCoordinator`, publicació binària, lifecycle, estat efectiu i visibilitat dels recursos.
- [x] Implementar el combo SIMBAD/Gaia/Combinat, Baixar dins les files i selecció automàtica segons disponibilitat; preservar la tria durant la sessió i invalidar profunditat/picking en canviar de font. [Proves i captura](../../evidencies/pas5.1/selector-catalegs.md).
- [x] Integrar amb els canvis preservats de navegació, horitzó i terreny per tessel·les en una branca separada de `main`; comprovar backend, frontend i navegador conjuntament. [Resultats de la integració](../../evidencies/integracio-navegacio-simbad/README.md). No tanca la resta d'homologació del pas.
- [x] Implementar una política fotomètrica amb procedència separada per bandes i color estel·lar empíric. [Evidència de color](../../evidencies/pas19.1/color/README.md) i [píxel/picking a ull nu](../../evidencies/pas5.1/fotometria-bortle/README.md).
- [ ] Tancar la paritat render/picking en tots els modes i condicions de la matriu d'homologació.
- [ ] Integrar cerca, inspecció, focus, seguiment i referències persistents; migrar únicament quan sigui necessari.
- [ ] Corregir el comportament GLSL no definit i homologar la resposta perceptiva amb mesures, sense modificar l'atmosfera fora d'abast.
- [x] Verificar els quatre escenaris de disponibilitat, actualitzacions, cancel·lació, corrupció i recuperació.
- [ ] Executar proves unitàries, integració real, regressions i homologació visual de les constel·lacions de referència.
- [ ] Mesurar càrrega, reconciliació, RAM, GPU, bridge, picking i frame time; recollir evidències.
- [x] Incorporar les atribucions i condicions de reutilització al README principal.
- [x] Actualitzar inventari, manual, dependències, document del pas i pla; validar enllaços i estructura.

## Proves i evidències obligatòries

### Backend: dades i ciència

- [x] Esquema i unitats TAP, nuls, magnituds negatives, coordenades extremes, respostes malformades o truncades, overflow, cardinalitat i validació d'integritat.
- [x] Regeneració determinista des del mateix snapshot; manifest i checksum correctes; fallades i cancel·lació no substitueixen una versió vàlida.
- [x] Identitats amb namespace, Gaia de 64 bits, referències creuades, RA 0/360, pols, èpoques, moviment propi, incerteses, ambigüitats i sistemes múltiples.
- [x] Regressió obligatòria: Gaia conté una font més brillant que una font absent de Gaia però present a SIMBAD; aquesta darrera s'incorpora independentment de `min_gaia_mag`. La prova ha de fallar amb l'algoritme anterior.
- [x] Una font comuna no es duplica; components diferents no es fusionen indegudament; flux integrat de sistemes múltiples no es compta dues vegades.
- [x] G/V i B−V/BP−RP no es confonen; conversió dins domini, valors absents, color neutre i estimacions identificades.
- [ ] Cerca, resolució de picking i identitats persistents coherents. Cap ruta de producció activa dades sintètiques.

### Frontend i integració

- [x] Buffer binari real amb posicions, magnituds, colors i índexs; verificació de layouts, versions, quantitats i hash de contingut.
- [ ] Visibilitat del suplement, paritat CPU/GPU, mida de punt, diferents DPR/FOV, mode ull nu/càmera/telescopi i PSF estable.
- [ ] Regressions atmosfèriques, contaminació lumínica, crepuscle i horitzó DEM; picking exclou les fonts realment ocultes.
- [ ] Canvi de catàleg, resync, reconnexió, cancel·lació, seleccions obsoletes, alliberament de recursos i navegació fluida.
- [x] Entrada oficial real: dataset → port/adaptador → domini/aplicació → escena → bridge → Three.js → píxel → picking → inspecció/focus/seguiment.
- [ ] Documents de constel·lacions d'usuari antics, mesures, traces i altres regressions dels passos afectats.

Les proves normals han de ser reproduïbles sense xarxa. Separar les proves amb SIMBAD real de les unitàries i utilitzar fixtures amb procedència i drets compatibles. Les dades sintètiques de prova, si calen, han d'estar etiquetades i aïllades del runtime.

### Homologació astronòmica

Crear un escenari reproduïble a `docs/reference-scenarios/stellar-catalog-integrity.json` o a la ubicació equivalent segons les convencions. Els valors següents són orientatius per caracteritzar la regressió, no font de dades de producció. Verificar-los independentment, considerant època, variabilitat i components.

| Estrella d'Orió | RA aproximada (°) | Dec aproximada (°) | V aproximada |
|---|---:|---:|---:|
| Betelgeuse | 88,793 | +7,407 | Variable |
| Rigel | 78,634 | −8,202 | 0,13 |
| Bellatrix | 81,283 | +6,350 | 1,64 |
| Saiph | 86,939 | −9,670 | 2,09 |
| Mintaka | 83,002 | −0,299 | 2,23 |
| Alnilam | 84,053 | −1,202 | 1,69 |
| Alnitak | 85,190 | −1,943 | 1,77 |
| Meissa | 83,784 | +9,934 | 3,4 |

- [x] Verificar individualment les set estrelles principals d'Orió: identitat, coordenades, banda, separacions angulars, geometria del cinturó i representació quan són físicament visibles. No n'hi ha prou amb detectar set punts en pantalla.
- [ ] Homologar Osa Major, Osa Menor, Cassiopea, Cigne, Taure, Lleó, Escorpí, Creu del Sud, Cotxer i Bessons amb les seves estrelles de referència.
- [x] Verificar també Sirius, Canopus, Arcturus, Vega, Capella, Procyon, Achernar, Altair, Antares, Aldebaran, Spica, Fomalhaut i Polaris.
- [x] Definir toleràncies angulars i fotomètriques abans de l'homologació; justificar-les segons precisió de la font, època, variabilitat, components i mode de representació.
- [x] Registrar cobertura global i per intervals i comparar, quan sigui possible, amb fonts independents legalment utilitzables. No afirmar completesa absoluta a partir de les constel·lacions de control.

### Homologació visual i rendiment

Reproduir la incidència amb els paràmetres llegibles de la captura: latitud 41,212403°, longitud 0,807272°, alçada efectiva aproximada 377,6 m, azimut 142,1°, altitud de càmera 31,6°, FOV horitzontal 67,7°, hora 23:35 CET (22:35 UTC). La data simulada no és inequívoca; recuperar-la o fixar-ne una d'equivalent documentada. Utilitzar exactament el mateix instant i configuració abans/després.

- [x] Captures del catàleg antic, SIMBAD sol, SIMBAD + Gaia, amb i sense traçat de constel·lacions; inspecció de les estrelles principals.
- [ ] Cel fosc, cel urbà, crepuscle i oclusió per terreny. Les estrelles brillants destaquen sense excepcions artificials ni discos exagerats.
- [x] Mode instrumental amb zoom i fonts profundes; vídeo de navegació, canvi de font i picking.
- [ ] Mesures comparables de temps de càrrega i reconciliació, RSS, memòria GPU estimada, draw calls, P50/P95 de frame time, latència de picking, bytes del bridge i temps de resync.
- [ ] Verificar que el catàleg no es retransmet per frame/tick, i que no hi ha fuites després de canvi de versió o `dispose()`.

Fixar escenaris, maquinari, resolució, pressupostos vigents i eventuals llindars nous abans de mesurar. Documentar desviacions, no inventar resultats ni certificar una prova no executada. Les evidències viuen a `docs/evidencies/pas5.1/` amb README, instruccions de reproducció, captures reals, informes de cobertura i astrometria, resultats de tests, mètriques i limitacions.

## Criteri de sortida

El pas queda completat només quan:

- El cel base funciona amb fonts astronòmiques reals i dades locals sense Gaia; no hi ha estrelles procedimentals de producció.
- Les set estrelles principals d'Orió i els altres escenaris astronòmics de control superen les toleràncies justificades. Les limitacions de cobertura són visibles i documentades.
- El selector respecta SIMBAD/Gaia/Combinat i els valors per defecte segons fonts locals vàlides. Els modes individuals exclouen l'altra font i Combinat reconcilia identitats i astrometria; els sistemes múltiples tenen política explícita de fotometria integrada.
- Es preserven les bandes fotomètriques, identitat, cerca, picking, focus, seguiment, documents i les regressions ambientals i instrumentals. La profunditat local correspon al catàleg seleccionat i el canvi retira els recursos anteriors.
- L'aplicació arrenca amb l'entrypoint oficial, el lifecycle i la recuperació funcionen i els recursos són persistents i binaris.
- El snapshot i els camps utilitzats tenen drets de distribució compatibles amb l'ús previst, o autorització suficient; el README principal conté les atribucions i es compleixen els avisos addicionals aplicables.
- Les proves, mesures de rendiment i evidències visuals són reproduïbles, i les desviacions tenen acceptació explícita quan és necessària.
- El document, l'inventari, el manual, el pla i els enllaços reflecteixen el resultat real.

Si una condició no es compleix, mantenir `parcial` només si hi ha una vertical observable; altrament `pendent`. Registrar els bloquejos concrets i les proves que falten.

## Fora d'abast

Nova arquitectura general de renderitzat, motor d'efemèrides, simulació orbital de binàries, predicció de variabilitat estel·lar, recalibratge global de VIIRS/XOCL, finalització dels passos 24/25, plate solving, canvi dels traçats de constel·lacions per dissimular errors, negociació de permisos Gaia, refactoritzacions alienes i dependència executable de TerraLab. No introduir cap catàleg alternatiu amb drets dubtosos ni presentar una aproximació decorativa com a resultat científic.

## Instrucció per a Codex

Carregar `plan` i `terralab-manel-style`, llegir les normes i executar aquesta vertical per ordre expressa del propietari. Treballar a `simbad_stars` des de `main`, mantenir les caselles i evidències al dia i no iniciar altres passos. Si una skill no és accessible, aplicar el protocol documentat i comunicar-ho. No fusionar la branca a `main` sense autorització.

Actualitzar les referències necessàries al Pas 5 i als altres passos afectats sense reescriure la història ni alterar-ne l'estat injustificadament. Mantenir les atribucions al README principal. Quan tots els criteris es compleixin, moure aquest mateix document a `completat/`, actualitzar índex, dependències i enllaços i recuperar el punt de represa anterior del pla general. Si queda parcial, mantenir-lo a `pendent/` amb el treball concret pendent i la traçabilitat de la interrupció.

## Auditoria de branca

El [registre d’evidències](../../evidencies/pas5.1/README.md) fixa el mapa de transformació, les diferències del binari històric i els permalinks de l’oracle. El mirall oficial del CfA respon a `TAP_SCHEMA`. `otypedef.path` identifica la jerarquia estel·lar i `h_link` enllaça objectes. `flux` conserva sistema, qualitat i bibcode per mesura. La font de Sirius en V, per exemple, és `2002yCat.2237....0D`. El CDS publica la base sota ODbL. L’article 2.4 distingeix els drets sobre el contingut i les condicions del CDS remeten a les llicències dels contribuïdors. Fins a verificar les procedències individuals, l’adquisició és local a petició i les distribucions de la branca exclouen els registres de SIMBAD i Gaia.

### Resultat de l’adquisició

El mirall ha retornat 8.306 files amb V ≤ 6,5 i 32.505 entre 6,5 i 8. La base resident cobreix tota l'esfera; el seu pressupost és de 100.000 registres generals i no un tall fix V=8. Els candidats de la jerarquia estel·lar de SIMBAD mantenen el tipus i la qualitat. El domini exclou magnituds de qualitat E i esclats històrics. Hi ha 46 referències V diferents i 18 mesures V sense bibcode. Els drets sobre la compilació consten al README. La redistribució comercial d’aquest conjunt de mesures continua pendent.

## Fita executable del 30 de novembre de 2026

SIMBAD sol representa 8.142 fonts locals. Amb el general DR3 hi ha 62.693 fonts residents. Les set estrelles principals d’Orió compleixen els controls astromètrics i fotomètrics. S’ha verificat la selecció al píxel de les vuit entrades d’Orió, la representació de 34 estrelles de les altres deu constel·lacions i una consulta de càmera de 66.435 fonts profundes. La substitució de la geometria i la reconnexió s’han observat amb l’entrypoint oficial. El registre conserva les diferències fotomètriques, les proves fallides i les incidències documentals prèvies. [Arrencada manual, valors i evidències](../../evidencies/pas5.1/README.md)

El 30 de novembre s'ha corregit una incidència de biblioteca local: SIMBAD no existia sota `data/sky/simbad` de l'arrel configurada, tot i que Gaia era present sota `data/sky/gaia`. El snapshot privat verificat s'ha instal·lat localment; el lector confirma 8.306 fonts, Gaia 62.723 i el gestor marca SIMBAD `READY`. Les dades no s'inclouen al commit. Cal reiniciar o recarregar el servidor iniciat abans de la instal·lació.

## Treball pendent

- [x] Corregir la pèrdua estel·lar a ull nu i homologar la matriu Bortle 1–9 i els controls, per ordre del propietari. PSF admissible de V=7,4 amb senyal en les quatre fases de píxel; V=8 exclosa amb límit 7,6; picking real a Bortle 1 i exclusió a Bortle 9; FOV/DPR i regressió instrumental verificats. [Diagnòstic, oracle, mapa, toleràncies i resultats](../../evidencies/pas5.1/fotometria-bortle/README.md).
- [x] Corregir la previsualització de càmera, el fons panoràmic duplicat, la màscara daurada i el refresc després de salts temporals. Exposició única V2 de referència, PSF i traces fotomètriques, ISO com a guany, clipping/picking compartits, edicions preservades davant snapshots intermedis. Comparació GPU i vertical Firefox/Chromium sense moure el cursor. [Causes, decisions, proves i limitacions](../../evidencies/pas5.1/camera-fotografia/README.md).
- [x] Corregir el seguiment sideral sense selecció, conservar l'orientació del camp i renovar els recursos sense pampallugues, inclòs zoom i camp de 0,152°. Perfil puntual i saturació individual revisats amb 10.000 mm, f/1,8, ISO 800 i 500 s; composició HDR lineal i halo normalitzat. Deriva GPU de 0,0036 px a Chromium i 0,0023 px a Firefox; zero frames sense recurs als recorreguts de seguiment, zoom i renovació. [Mapa, toleràncies, proves i limitacions](../../evidencies/pas5.1/seguiment-continu/README.md).
- [x] Aïllar consulta, cancel·lació i recurs profund per connexió. Dos camps simultanis Chrome–Firefox no es substitueixen; picking amb el mateix requestId retorna al sol·licitant, i desconnectar retira les dades del propietari. Connectar una vista no canvia el mode compartit. [Contracte de protocol 3 i evidències](../../evidencies/pas5.1/seguiment-continu/README.md).
- [x] Retirar l'ordre de demostració diferida que sobreescrivia l'objectiu tres segons després de la primera connexió. Arrencada en fred verificada amb enquadraments explícits i recompte profund de cada vista, sense modificar dades ni afegir esperes al producte.
- [ ] Calibrar una resposta espectral i un detector reals, cel estès i processament fotogràfic, si s'aprova aquest abast. V2 és una referència explícita de presa única nocturna; la fotografia apilada aportada pel propietari no és un oracle radiomètric de 50 s a ISO 200. No tanca per si sola la paritat instrumental general de la casella anterior.

- Integració amb navegació, terreny (`3eb3d93`) i Pas 19.1 (`5c23454`) incorporada a `main`. [Versió conjunta i comprovacions](../../evidencies/integracio-navegacio-simbad/README.md); es conserven oberts els criteris d'homologació fotomètrica i astromètrica propis del Pas 5.1.

- [x] Investigar la capacitat real de l'API i els límits locals per ampliar el camp exclusivament SIMBAD, a petició del propietari l'1 de desembre de 2026. La consulta agregada completada compta 341.279 candidats fins a V ≤ 10, 2.152.529 fins a V ≤ 12 i 5.141.332 amb posició i V finita en tota la selecció. [Límits verificats, consultes, disponibilitat i proposta](../../evidencies/pas5.1/capacitat-api-simbad.md). La recerca no amplia el snapshot instal·lat ni certifica una nova cobertura.
- [x] Implementar la descàrrega SIMBAD per lots amb magnitud màxima configurable al gestor, represa, ampliació incremental, checksums i publicació transaccional. Adquisició real fins a V ≤ 8: 40.811 registres en total i 40.416 fonts residents. [Lots, contractes, proves i incidències](../../evidencies/pas5.1/lots-simbad.md).
- [ ] Homologar dades reals a magnituds superiors a V=8 i els volums grans de la càrrega local progressiva. La ruta profunda i la represa tenen proves amb fixtures; els 5.141.332 candidats comptats requereixen filtres i verificació abans de representar-los.
- [x] Aplicar el selector aclarit pel propietari: tres modes, predeterminat segons disponibilitat, Baixar a les files, teclat i recàrrega de navegador. [Evidència vigent](../../evidencies/pas5.1/selector-catalegs.md). El [mode exclusiu anterior](../../evidencies/pas5.1/simbad-exclusiu.json) es conserva com a evidència històrica.
- [x] Lliurar una versió executable amb els catàlegs locals verificats.
- [x] Restituir la gestió Gaia instal·lada: Baixar actiu al combo, magnitud G configurable, lots incrementals, pausa/represa, verificació local i eliminació confirmada. Preservar el general i les tesel·les vàlides; prova real G=15 amb zero consultes TAP i manifest intacte. [Fita de biblioteca i profunditat](../../evidencies/pas5.1/biblioteca-profunditat/README.md).
- [x] Garantir l'obertura de la fitxa demanada quan el catàleg de capes arriba després del clic Baixar. Prova de navegador amb dues metadades reals retardades, sense descàrregues ni eliminacions.
- [x] Retirar els talls fixos de magnitud 8 del general, la càrrega per camp, els controls i la visibilitat instrumental. Conservar les identitats per namespace i la visibilitat ambiental. Corregir revisions de consulta després de recàrregues i canvis d'estat. La prova local de píxel/picking no substitueix l'homologació completa que continua pendent.
- [ ] Contrastar la fotometria publicada de Meissa, Albireo, Algieba, Shaula i Castor amb les referències del sistema, del component o de la variabilitat. La tolerància es manté en 0,25 mag.
- [ ] Tancar les comprovacions de píxel, DPR, crepuscle i estabilitat de memòria que encara figuren obertes al [registre d’evidències](../../evidencies/pas5.1/README.md).
- [ ] Verificar els drets individuals per redistribuir el snapshot i l’autorització comercial corresponent. La distribució de la branca només inclou programari, documentació i evidències.
- [ ] Certificar el criteri de sortida. La subfita 7.1-D és el punt de represa general preservat.
