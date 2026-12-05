# Capacitat de SIMBAD i ampliació de cobertura

Recerca de l'1 de desembre de 2026, a petició del propietari. El camp actiu continua utilitzant exclusivament SIMBAD. Aquesta recerca consulta metadades i recomptes agregats; no descarrega ni instal·la un catàleg nou.

La [fita posterior del mateix dia](lots-simbad.md) implementa la magnitud configurable, la descàrrega incremental i una biblioteca real fins a V ≤ 8. Els límits de l'aplicació que es descriuen a continuació corresponen al codi auditat abans d'aquesta ampliació.

## Situació local verificada

El snapshot local conté 8.306 registres amb Johnson V ≤ 6,5. El camp resident en representa 8.142 després d'excloure 138 components i 26 registres per qualitat o transitoris. El ZIP ocupa 804.443 bytes; `stars.json`, 4.377.451 bytes sense comprimir. L'auditoria anterior va comptar 32.505 registres addicionals entre 6,5 i 8: 40.811 candidats fins a V ≤ 8 abans dels filtres de domini. És un recompte de cobertura, no una descàrrega ni una homologació de l'extensió.

## Cobertura ampliada comptada al servei

Una consulta TAP asíncrona completada l'1 de desembre de 2026 ha retornat 34.703 grups per magnitud V i `QUERY_STATUS=OK`, sense truncament. La resposta agregada ocupa 1.245.458 bytes. Els recomptes sumen les files de la jerarquia estel·lar amb posició no nul·la, filtre `V`, sistema `V` i magnitud numèrica finita:

| Selecció | Candidats abans dels filtres de domini |
|---|---:|
| V ≤ 6,5 | 8.306 |
| V ≤ 8 | 40.811 |
| V ≤ 10 | 341.279 |
| V ≤ 12 | 2.152.529 |
| V ≤ 16 | 3.937.612 |
| V ≤ 20 | 4.899.181 |
| Tota la selecció amb V finita | 5.141.332 |

Els dos primers recomptes coincideixen amb els de l'auditoria anterior. Els 5.141.332 són files candidates amb fotometria V de la selecció, no estrelles independents homologades: encara cal validar coordenades, qualitat, identitats, sistemes i components, i la cardinalitat dels joins a cada partició. No s'ha comptat el total de totes les estrelles de SIMBAD sense exigir V i no s'han inclòs galàxies ni altres classes fora de la jerarquia utilitzada.

La consulta es va comprovar completada 210 segons després d'enviar-la; aquest interval inclou el temps entre comprovacions i no és un benchmark del temps exacte d'execució. [ADQL, capacitats, recomptes, estats i incidències](capacitat-simbad.json). Només s'ha recuperat l'histograma agregat; no s'han descarregat els cinc milions de registres. Els treballs remots temporals s'han eliminat després de recuperar-ne els resultats.

## Límits del servei i de l'aplicació

La resposta de [capabilities del mirall CfA](https://simbad.cfa.harvard.edu/simbad/sim-tap/capabilities) anuncia:

| Paràmetre | Valor per defecte | Màxim anunciat |
|---|---:|---:|
| Files de sortida per consulta | 50.000 | 2.000.000 |
| Durada d'execució del treball | 1.080 s | 3.600 s |
| Files d'una taula pujada | 200.000 | 200.000 |
| Retenció dels treballs | 432.000 s (5 dies) | 8.640.000 s (100 dies) |

El límit de pujada no és el límit d'estrelles descarregables. `MAXREC` limita cada resultat, no la mida total d'una biblioteca local. El màxim anunciat tampoc garanteix que una consulta complexa acabi en aquest temps o autoritza qualsevol patró de descàrrega.

La [documentació d'Astroquery](https://docs.astropy.org/projects/astroquery/en/stable/simbad/simbad.html#a-warning-about-query-rate) adverteix de bloquejos temporals si se superen aproximadament 5–10 consultes per segon. La [referència del client](https://docs.astropy.org/projects/astroquery/en/stable/api/astroquery.simbad.SimbadClass.html) transmet la recomanació de SIMBAD de no superar sis consultes per segon. Cal treballar amb consultes agrupades, baixa concurrència, espera progressiva i represa local. Les [consultes asíncrones](https://docs.astropy.org/projects/astroquery/en/stable/api/astroquery.simbad.SimbadClass.html#astroquery.simbad.SimbadClass.query_tap) permeten separar l'execució del treball de la connexió HTTP.

TerraLab imposa límits propis més restrictius: `MAX_ROWS=50000` a l'adquisidor, menys de 50.000 registres al lector, 32 MiB per resposta i per membre del ZIP, i V ≤ 6,5 a les consultes, la validació, la variant i la informació mostrada. No n'hi ha prou a augmentar `MAXREC`: aquests contractes també han de canviar amb proves d'integritat i rendiment.

El transport actual espera com a màxim 90 segons per operació HTTP i utilitza `/sync`; encara no implementa adquisició asíncrona amb represa per particions. El buffer observat per a 8.142 fonts ocupa 219.836 bytes i els atributs gràfics, 260.544 bytes: 27 i 32 bytes per font, respectivament. Són només els buffers mesurats, sense incloure diccionaris Python, índexs de cerca, còpies temporals, astrometria auxiliar ni la resta de l'escena. No es pot extrapolar aquest mínim a una garantia de memòria o rendiment per a milions de fonts.

## Disponibilitat i verificació remota

El [CDS informa d'una incidència](https://cds.unistra.fr/) que degrada els serveis d'Estrasburg. El mateix avís identifica el mirall CfA i indica dades ingerides fins al 14 d'octubre de 2026. La consulta de capabilities al servidor d'Estrasburg ha retornat HTTP 404; el mirall CfA ha respost correctament.

També existeix un [catàleg progressiu SIMBAD HiPS](https://hipscat.cds.unistra.fr/HiPSCatService/Simbad/), però el mateix avís del CDS inclou els HiPS de catàlegs entre els serveis temporalment no disponibles. No s'ha comprovat la seva equivalència de camps, fotometria, versions i identitats amb el snapshot TAP actual, i no s'ha incorporat com a dependència.

Una consulta síncrona de recompte fins a V ≤ 8 ha esgotat els 60 segons locals d'espera. S'ha interromput la sèrie per no acumular consultes costoses. Els recomptes i les consultes efectivament executades consten a [l'evidència estructurada](capacitat-simbad.json), inclosos els errors i l'estat del treball asíncron.

El primer intent d'agrupació amb `FLOOR()` al `GROUP BY` va retornar HTTP 400; l'intent asíncron amb `ORDER BY v.flux` també va ser rebutjat pel parser ADQL. La consulta reeixida agrupa directament per `v.flux`, sense ordenar al servidor, i calcula els llindars sobre la resposta agregada. Aquestes incidències no s'han tractat com a resultats vàlids de cobertura.

## Via d'ampliació

Per ampliar el conjunt utilitzable, cal adquirir per particions disjuntes i amb represa, verificar `QUERY_STATUS` i els recomptes de cada partició, deduplicar per identitat i mantenir manifests amb procedència i checksums. Una partició que arriba a `MAXREC` no acredita completesa. Per a un volum gran, el catàleg general i les tesel·les locals profundes han de compartir identitats i política de sistemes múltiples; només el subconjunt necessari ha de residir al render. Es manté Python → escena neutral → bridge binari → Three.js persistent.

El límit científic del model actual és la disponibilitat de posició i fotometria V vàlides. SIMBAD és una compilació bibliogràfica heterogènia, no un cens complet i homogeni del firmament: així ho explica la seva [presentació oficial](https://simbad.astro.unistra.fr/simbad/). Una estrella sense V no s'ha de representar amb una magnitud inventada; incorporar altres bandes requeriria una política explícita amb procedència, estimacions i validesa documentades. L'augment de files tampoc elimina les diferències entre sistemes i components.

La proposta tècnica és aspirar als 5,14 milions de candidats amb astrometria i V disponibles, subjectes a validació, mitjançant una biblioteca local progressiva amb un general ampliat i profunditat carregada per camp. El conjunt V ≤ 8 és una ampliació intermèdia ja quantificada, no un sostre científic. El màxim adequat no es pot equiparar a tots els objectes de la base, que també inclou galàxies i altres classes. No s'ha fixat un sostre resident nou ni s'han promès taxes de frames sense mesurar-les. Es conserven els bloquejos de redistribució dels continguts individuals del [Pas 5.1](../../tasques/completat/pas5.1-cataleg-estellar-simbad.md); el README principal continua contenint les atribucions.

## Comprovacions documentals

`git diff --check` i la verificació de coherència dels recomptes JSON han passat. `python tools/validate_docs.py` i `python tools/check_doc_links.py` continuen indicant les 13 incidències i els sis enllaços trencats previs dels passos 7.1/7.2, sense incidències als documents d'aquesta recerca. No s'han repetit proves de l'aplicació perquè no se n'ha modificat el codi ni el catàleg instal·lat.
