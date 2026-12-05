# Pas 36.1 — Trànsits pel meridià de la Lluna i els planetes

> **Estat:** pendent. **Estat funcional:** no implementat. **Origen:** planificat. **Abast vigent:** trànsit superior local, diürn o nocturn, a la pestanya Efemèrides.

## Descripció funcional

A **Cel → Efemèrides → Més…**, el tipus **Trànsit pel meridià** mostra el pas del centre de la Lluna o d'un planeta pel meridià superior de l'observador. Cada targeta indica cos, instant UTC, altura i azimut, si és de dia o de nit, i la base de visibilitat. Els trànsits diürns es poden consultar igual que els nocturns. Clicar una targeta fixa el rellotge a l'instant del trànsit i centra el cos amb el mecanisme existent.

El [pas 31](../completat/pas31-millor-nit-planificador.md#descripció-funcional) ja anomena aquest fenomen «trànsit pel meridià». Aquest pas és independent de la petició de [trànsits davant del Sol i ocultacions lunars](../completat/pas36.2-transits-solars-ocultacions.md). La descoberta actual calcula mínims de separació i solapaments aparents, i la fitxa del pas 36 mostra fites geocèntriques: cap dels dos recorreguts ofereix ara trànsits meridians locals.

## Fonts a consultar

- [USNO, definicions de sortida, posta, trànsit i crepuscle](https://aa.usno.navy.mil/faq/RST_defs): consultada la definició del pas del centre pel meridià. La Lluna i els planetes poden assolir l'altura màxima en un instant lleugerament diferent: no se substitueix el creuament pel màxim d'altura.
- [USNO, taules de sortida, posta i trànsit](https://aa.usno.navy.mil/data/mrst): servei de referència identificat; contrast numèric pendent d'execució.
- [NASA/GSFC, trànsits de Mercuri davant del Sol](https://eclipse.gsfc.nasa.gov/transit/catalog/MercuryCatalog.html?level=1): consultada per delimitar un fenomen diferent. No se n'importen dades ni imatges.

## Objectiu

Oferir la primera consulta local de trànsits meridians a la finestra d'efemèrides: Lluna com a mínim i planetes amb nucli que cobreixi l'interval. Retornar només els trànsits no oclosos pel perfil aplicable del pas 22, sense descartar cap esdeveniment només perquè el Sol sigui sobre l'horitzó. «Visible» significa aquí **geomètricament no oclòs**, no detectable a ull nu a plena llum.

## Dependències

**Depèn de:**
- [Pas 22 — Trajectòries i visibilitat sobre l'horitzó real](../completat/pas22-trajectories-visibilitat.md).
- [Pas 32 — Motor general d'efemèrides](../completat/pas32-motor-efemerides.md), primitives SPICE, mostreig i refinament ja disponibles.
- [Pas 33 — Cercador d'objectes i efemèrides](../completat/pas33-cercador-objectes-efemerides.md), directori compartit i navegació ja disponibles.

**En depenen:**
- [Pas 38 — Homologació final](pas38-homologacio-final.md). El càlcul es podrà reutilitzar més endavant al planificador del pas 31, però integrar-hi el diamant no forma part d'aquest lliurament.

## Codi existent a reutilitzar

- **Repositori actual:** [posicions aparents](../../../backend/src/terralab3d/application/observable_positions.py), [perfil i classificació del pas 22](../../../backend/src/terralab3d/application/apparent_trajectory.py), [mostreig i refinament temporal](../../../backend/src/terralab3d/domain/eclipses/temporal.py) i [servei de consultes](../../../backend/src/terralab3d/application/sky_event_queries.py).
- **Interfície:** [contracte d'efemèrides](../../../frontend/src/contracts/ephemeris_query_contracts.ts) i [finestra compartida](../../../frontend/src/view/ui/components/SkyDiscovery.ts).
- **Projectes de referència autoritzats:** cap incorporació de codi extern per a aquest pas.

## Flux tècnic

1. Capturar observador, altura i perfil d'horitzó aplicable; validar interval UTC, filtre opcional per cos i pàgina. Per defecte consultar set dies en activar el tipus. Acotar la consulta a 31 dies per petició. No recalcular-la en girar la càmera.
2. Amb les direccions topocèntriques locals del mateix adaptador que el pas 22, emmarcar el creuament d'est a oest del meridià superior. Refinar el zero de la component est i distingir la branca superior de la inferior amb la component equatorial al meridià. No usar només azimut 0°/180°, que és ambigu a prop del zenit, ni prendre l'altura màxima com a substitut. Deduplicar vores de lots; l'interval és tancat a l'inici i obert al final.
3. Al trànsit refinat, passar el limbe superior del cos pel mateix càlcul d'oclusió del pas 22. En absència de perfil o de dades en el sector, usar el seu límit astronòmic i indicar la procedència. Classificar el context lluminós a partir de l'altura del centre del Sol al mateix instant com a «Sol sobre l'horitzó geomètric» o «Sol sota l'horitzó geomètric», sense convertir-lo en filtre ni en predicció de detectabilitat.
4. Afegir un tipus propi al directori **Efemèrides**, amb ordre UTC, filtres només a la finestra i targetes reutilitzades. No barrejar per defecte els trànsits diaris amb les cinc conjuncions/solapaments destacats del resum. Retornar identificador, cos, instant, altura, azimut, context de llum, procedència, resolució i versió de nuclis.

## Errors, cancel·lació i recursos

Cancel·lar en tancar o canviar la consulta; descartar resultats si canvien l'observador, el perfil o els nuclis. Indicar els cossos sense cobertura en lloc d'inventar trànsits. Separar manca de cobertura de manca de trànsits visibles. Fer el mostreig en lots acotats fora del render i no escanejar OpenNGC per a aquesta consulta. L'horitzó astronòmic és un recurs alternatiu explícit, no una afirmació de cobertura DEM.

## Tasques

- [ ] Afegir el tipus explícit de trànsit meridià superior amb sortida tipada.
- [ ] Refinar el creuament i reutilitzar la comprovació d'horitzó del pas 22.
- [ ] Afegir el filtre per tipus i cos, així com targetes amb etiqueta de llum, al directori.
- [ ] Mantenir el salt temporal i el centrat existents, i verificar que no canvien les aproximacions ni els eclipsis.

## Criteri de sortida

A la mateixa ubicació i en dates de prova, el directori mostra un trànsit lunar diürn i un de nocturn que superen l'horitzó. Una carena que en tapa un el treu de la llista sense canviar l'instant de l'altre. Es pot consultar com a mínim un planeta cobert pels nuclis de prova i saltar-hi des de la targeta. El resum ordinari d'efemèrides no queda ocupat pels trànsits rutinaris.

## Proves i evidències obligatòries

- [ ] Contrastar un trànsit de Lluna i un d'un planeta amb taules USNO per a les mateixes coordenades; conservar data, posició, convencions i tolerància justificada (objectiu inicial: 2 minuts per a taules arrodonides al minut).
- [ ] Provar creuament superior i inferior, pas proper al zenit, vora d'interval i ordre/paginació sense duplicats.
- [ ] Provar Sol per sobre i per sota de l'horitzó, carena sintètica, sector DEM incomplet, nucli absent, cancel·lació i revisió obsoleta.
- [ ] Verificar el filtre i el salt a data/cos en Chromium amb el backend real. Desar taula de contrast i captures diürna/nocturna a `docs/evidencies/pas36.1/` quan s'hagin generat.

**Resultats verificats:** inspecció del codi i documentació de `best_today` a `54bc261`. Cap prova funcional del nou trànsit executada.

## Fora d'abast

- Trànsits davant del Sol o del disc d'un planeta, ocultacions lunars, ombres de satèl·lits i cens d'eclipsis.
- El Sol com a protagonista del llistat, planetes nans, estrelles, notificacions i integració al planificador.
- Predicció de detectabilitat a plena llum i simulació meteorològica.

## Instrucció per a Codex

Implementa primer el càlcul topocèntric i les proves del creuament, després integra el tipus a la pestanya existent. Reutilitza el motor de visibilitat del pas 22 i la comanda de navegació del pas 33. Evita un filtre nocturn o una ruta de render alternativa. No ampliïs el significat de «trànsit» a un pas davant d'un disc. Actualitza inventari, manual, evidències i caselles només amb resultats verificats.

## Treball pendent

- [ ] Implementar i contrastar els dies i observadors de prova abans de moure el pas a completat.
