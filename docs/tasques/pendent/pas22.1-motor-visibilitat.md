# Pas 22.1 — Motor compartit de franges de visibilitat

> **Estat:** pendent. **Estat funcional:** parcial. **Origen:** planificat. **Abast vigent:** reutilització del càlcul del pas 22 i consulta de franges per a un observador, un interval UTC i un conjunt d'objectes.

## Descripció funcional

El pas 22 ja classifica la trajectòria de l'objecte seleccionat sobre l'horitzó real. Aquest comportament no canvia. La capacitat nova és consultar totes les franges visibles d'un conjunt d'objectes sense passar pel renderer ni repetir una petició de bridge per objecte. El motor no recomana objectes ni defineix què és una nit.

## Fonts a consultar

- [Pas 22 — Trajectòries i visibilitat sobre l'horitzó real](../completat/pas22-trajectories-visibilitat.md), consultat a `6b46a56`: comportament, contracte de bridge i proves de regressió.
- [Normes d'arquitectura](../../normes-arquitectura.md), consultades a la mateixa base: responsabilitats de domini, aplicació i transport.

## Objectiu

Obtenir, amb el mateix càlcul que utilitza el pas 22, franges temporals tipades per objecte, mantenint la paritat de la trajectòria individual i de les seves transicions.

## Dependències

**Depèn de:**
- [Pas 22 — Trajectòries i visibilitat sobre l'horitzó real](../completat/pas22-trajectories-visibilitat.md)

**En depenen:**
- [Pas 31.1 — Consulta espacial d'objectes visibles](../completat/pas31.1-consulta-espacial-visibilitat.md)

## Codi existent a reutilitzar

- **Repositori actual:** [`ApparentTrajectorySampler.sample_visibility`](../../../backend/src/terralab3d/application/apparent_trajectory.py), [`HorizonCoordinator`](../../../backend/src/terralab3d/application/horizon_coordinator.py), [classificació i segmentació de domini](../../../backend/src/terralab3d/domain/visibility/calculations.py) i [models de visibilitat](../../../backend/src/terralab3d/domain/visibility/models.py).
- **Projectes de referència autoritzats:** cap d'addicional. L'oracle de regressió és el comportament existent del pas 22.

## Flux tècnic

1. Caracteritzar la crida vigent de trajectòria individual i el resultat de `sample_visibility`. Reutilitzar-la si ja es pot compondre amb el nou cas d'ús. Si cal, extreure només la integració amb el perfil actiu o el transport que ho impedeixi, sense reescriure ni duplicar el mostreig, el llindar o l'algorisme d'oclusió.
2. Capturar un únic context per petició: observador físic amb latitud, longitud i cota de l'ull, interval UTC, mode d'horitzó i instantània del perfil amb versió i qualitat. L'aplicació resol el perfil una vegada; el càlcul no llegeix la càmera ni un perfil que pugui canviar a mitja petició.
3. Per cada identificador, reutilitzar els segments i les transicions refinades per retornar franges ordenades amb inici i fi UTC, estat i procedència. Conservar les oclusions interiors i distingir «cap franja visible» de «dades insuficients». El resultat per al lot no necessita geometria de render ni codificació de bridge.
4. Preservar el pas 22 com a consumidor de la mateixa capacitat, amb les mateixes mostres, esdeveniments, toleràncies i contracte binari. El lot pot calcular els objectes seqüencialment en la primera implementació.

## Errors, cancel·lació i recursos

Respectar el mode i el comportament de reserva de l'horitzó existent, amb qualitat explícita. No aprofitar un perfil d'una altra posició o cota fora de la política vigent. Propagar la cancel·lació entre objectes i durant el càlcul, i no publicar un resultat obsolet com a vigent. No afegir processos, memòria cau global ni dependències noves sense mesures.

## Tasques

- [x] Fixar la línia base del pas 22 abans de canviar el codi.
- [x] Definir el resultat de franges i resoldre el context d'observació una vegada per lot.
- [x] Connectar la capacitat comuna al camí existent i a una crida per lot, sense un segon algorisme.
- [x] Verificar la paritat i registrar la resolució i les toleràncies provades.

## Criteri de sortida

El punt d'entrada existent del pas 22 continua mostrant la mateixa visibilitat, transicions i qualitat en els escenaris de regressió. Una consulta per lot retorna, per a cada objecte, les mateixes franges que les consultes individuals equivalents. Un obstacle sintètic interior produeix dues franges visibles, i una manca de dades no es confon amb una oclusió.

## Proves i evidències obligatòries

- [x] Executar [les proves Python del pas 22](../../../backend/tests/test_trajectory_visibility_step22.py) i [les del contracte frontend](../../../frontend/src/tests/trajectory_visibility_step22.test.ts).
- [ ] Comparar el mateix objecte i interval en dos emplaçaments o cotes i amb terreny activat/desactivat; comprovar el camí de selecció real, no només una funció aïllada.
- [x] Incloure oclusió interior sintètica, dades insuficients, canvi de perfil i cancel·lació d'un lot; desar ordres i resultats a `docs/evidencies/pas22.1/`.

**Resultats verificats:** [regressions dirigides, lot i compilació frontend](../../evidencies/pas22.1/README.md). La comprovació de selecció amb DEM real continua pendent; el pas no es dona per completat.

## Fora d'abast

- Consulta espacial de catàlegs, càlcul de nit, filtres de producte, miniatures, rànquing i planificador.
- Variar el model d'horitzó, les toleràncies, la interfície o el contracte del pas 22 com a part del refactor.

## Instrucció per a Codex

Llegeix les normes i fixa els resultats de regressió. Intenta primer consumir `sample_visibility` i projectar-ne les franges; extreu només la frontera que bloquegi la reutilització. Valida tant la selecció habitual com el lot. No comencis el pas 31.1 fins que la paritat del pas 22 estigui documentada. Actualitza les caselles, l'inventari si canvia el comportament observable i les evidències; no marquis completat un cas no verificat.

## Treball pendent

- [x] Registrar una mesura reproduïble del cost de confirmació de trajectòries per al pas 31.1. [Comparativa amb OpenNGC i DEM](../../evidencies/pas31.1/README.md#contrast-amb-un-dem-real-del-montsant-2026-12-05).
