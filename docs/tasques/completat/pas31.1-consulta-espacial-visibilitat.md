# Pas 31.1 — Consulta espacial d'objectes visibles

> **Estat:** completat. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** preselecció espacial d'OpenNGC i franges confirmades per a un observador i un interval.

## Descripció funcional

Donats un punt d'observació, un interval i un o més sectors d'azimut, consultar quins objectes de cel profund hi passen mentre són visibles. L'equivalent és un `SELECT` espacial del cel que el sector escombra entre les dues hores. El resultat complet serveix tant al futur panell de recomanacions com al planificador.

## Fonts a consultar

- [Pas 31 — “El millor d'aquesta nit” i planificador](pas31-millor-nit-planificador.md) i [pas 22](../completat/pas22-trajectories-visibilitat.md), consultats a `6b46a56`: consumidors i comportament de referència.
- [Adaptador del catàleg NGC](../../../backend/src/terralab3d/infrastructure/adapters/ngc_catalog/adapter.py), consultat a la mateixa base: font RA/Dec, metadades i recursos derivats. Verificar les condicions del catàleg si es vol redistribuir un derivat; no afegir dades externes a aquesta fita.

## Objectiu

Evitar una consulta de trajectòria per cada registre del catàleg. El filtre espacial ha de produir un superconjunt conservador dels resultats visibles; la comprovació temporal només s'aplica als candidats. Mesurar el guany real en consultes estretes i el cost en consultes àmplies.

## Dependències

**Depèn de:**
- [Pas 22.1 — Motor compartit de franges de visibilitat](pas22.1-motor-visibilitat.md)

**En depenen:**
- [Pas 31 — “El millor d'aquesta nit” i planificador](pas31-millor-nit-planificador.md)
- [Pas 31.2](../pendent/pas31.2-planificador-observacio.md)

## Codi existent a reutilitzar

- **Repositori actual:** [`NgcCatalogAdapter`](../../../backend/src/terralab3d/infrastructure/adapters/ngc_catalog/adapter.py), [orquestració de cel profund](../../../backend/src/terralab3d/application/deep_sky_coordinator.py) i [models de cel profund](../../../backend/src/terralab3d/domain/deep_sky/models.py). Reutilitzar la transformació sideral compartida del pas 22 i la capacitat per lot del pas 22.1.
- **Projectes de referència autoritzats:** cap d'addicional. L'oracle inicial és la cerca exhaustiva sobre el mateix catàleg i perfil, complementada amb casos geomètrics de resultat conegut.

## Flux tècnic

1. Fixar observador físic, interval UTC i unió de sectors locals en azimut i altura. Dividir els sectors que creuen el nord si ho demana la representació. Fer servir una envolupant conservadora: no excloure altures negatives si el perfil permet un horitzó deprimit, ni inventar oclusions quan el perfil és incomplet.
2. Transformar la zona a angle horari i declinació amb la convenció vigent. A latitud fixa, el temps sideral local desplaça la zona en ascensió recta: `RA = temps sideral local − angle horari`, en les mateixes unitats. Cobrir tota l'escombrada contínua i la costura, no només les geometries inicial i final. Verificar època i referencial del catàleg i cobrir conservadorament la incertesa de transformació i discretització.
3. Representar la cobertura amb cel·les esfèriques o franges de declinació i intervals d'RA. Reutilitzar un índex compatible si existeix; en cas contrari crear un derivat NGC/IC per versió de catàleg, sense adoptar una base de dades o biblioteca nova per defecte. Consultar també les cel·les de frontera i deduplicar per identificador estable.
4. Confirmar els candidats amb el pas 22.1. Intersectar les franges sobre l'horitzó amb les franges dins del sector: ser visible a una hora i passar pel sector en una altra no és suficient. Retornar totes les interseccions temporals confirmades amb la qualitat, sense aplicar un límit de cinc ni barrejar-hi les metadades de presentació.

## Errors, cancel·lació i recursos

L'índex identifica la versió i el referencial del catàleg. Si no es pot garantir la cobertura, ampliar la consulta o recórrer a una alternativa exhaustiva acotada; si no es pot completar, indicar-ho explícitament. No emetre un resultat parcial com a complet. Si canvien la posició física, la cota, el perfil, els sectors o l'interval, descartar resultats obsolets. Girar la càmera no invalida per si sol la consulta. En sectors molt amplis, permetre el camí més barat segons la cobertura i les mesures.

## Tasques

- [x] Construir una consulta espacial conservadora per a NGC/IC amb un contracte de cobertura verificable.
- [x] Connectar el lot de candidats al motor del pas 22.1 i retornar la intersecció de les franges de visibilitat i sector.
- [x] Definir el tractament dels resultats incomplets, la invalidació, la cancel·lació i la deduplicació.
- [x] Comparar rendiment i cobertura amb la consulta exhaustiva, i documentar quan convé cada camí.

## Criteri de sortida

El punt d'entrada d'aplicació retorna identificadors i totes les franges confirmades per a una petició real sobre NGC/IC. La preselecció no perd cap objecte visible en els casos de referència, inclòs un objecte que només entra al sector a mig interval. Les consultes estretes redueixen el nombre de trajectòries confirmades; el temps i la memòria queden mesurats, sense imposar un llindar arbitrari.

## Proves i evidències obligatòries

- [x] Comparar índex i exhaustiva sobre NGC/IC real per a sectors estrets i cobertura ampla. Registrar candidats, franges, falsos negatius, temps per fase i memòria en fred i en calent.
- [x] Verificar costura d'RA i nord, cotes diferents, zenit/pols, perfil incomplet, visibilitat sense coincidència temporal amb el sector i aparició breu entre dos instants de referència. Fer servir resultats geomètrics coneguts per detectar errors compartits amb l'exhaustiva.
- [x] Mesurar fins a 500.000 registres amb una càrrega identificada com a sintètica si escau. Desar ordres i resultats a `docs/evidencies/pas31.1/`.

- [x] Repetir la comparativa amb DEM real: nord-oest i cel complet a dues cotes, amb perfil complet. [Prova del Montsant](../../evidencies/pas31.1/README.md#contrast-amb-un-dem-real-del-montsant-2026-12-05).

**Resultats verificats:** paritat exacta de franges amb l’exhaustiva en tots quatre casos amb DEM real. La consulta és independent del tancament visual del pas 22.1, que reutilitza el mateix motor i conserva les seves pròpies proves.

## Fora d'abast

- Panell, miniatures, rànquing, planificació automàtica i persistència de plans.
- Planetes, Lluna, Sol i satèl·lits: consumeixen efemèrides i no s'indexen com a objectes fixos.
- Actualització contínua durant el moviment, calibratge SQM/Bortle, cúpules i optimització en C.

## Instrucció per a Codex

Comença només amb el pas 22.1 verificat. Traça el catàleg NGC/IC i la transformació sideral existent; construeix el filtre conservador abans de pensar en rànquing. Demostra la cobertura amb una exhaustiva de referència i casos geomètrics independents. Connecta i mesura la consulta real d'aplicació. Atura't si no pots garantir la cobertura o demostrar una reducció útil de candidats; deixa el límit documentat, sense modificar la interfície ni implementar el pas 31 complet.

## Treball pendent

Cap dins l'abast del pas. Les recomanacions ja consumeixen la consulta; els blocs, filtres avançats, persistència i suggeriments queden al [pas 31](pas31-millor-nit-planificador.md).
