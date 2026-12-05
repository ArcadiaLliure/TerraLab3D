# Pas 31 — “El millor d'aquesta nit” i planificador

> **Estat:** pendent. **Estat funcional:** parcial. **Origen:** planificat. **Abast vigent:** “el millor d'aquesta nit” i planificador, integració observable i persistència associada.

## Descripció funcional

L'usuari consulta objectes recomanats per a la ubicació i nit actuals, els filtra i afegeix a un pla integrat a la barra temporal; allí mou i redimensiona blocs, veu qualitat, solapaments i trànsits de meridià, desfà eliminacions i pot generar una proposta automàtica editable.


**A `best_today` (parcial):** el panell de **Cel** mostra cinc objectes OpenNGC i tota la targeta centra la vista sense canviar l'hora. **Més…** obre **Explora el cel** a la pestanya de la nit, amb tots els objectes elegibles ordenats, avatars SVG, cerca immediata per fragments del nom, identificador o àlies i filtre d'orientació. No hi ha tall de magnitud. La cerca compara la llista completa i presenta targetes per lots. S'inclouen franges estimades d'almenys deu minuts amb mostreig de 90 s com a màxim i horitzó compartit amb el pas 22; **Actualitza** repeteix la consulta des del lloc i l'hora de simulació vigents. El planificador continua pendent.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle autoritzat de comportament.

Decisions tancades de referència:
- “El millor d'aquesta nit” és un panell lateral, obert des d'una targeta compacta a la dreta sobre el bloc de capes; no forma part del quadre de cerca.
- Cada resultat mostra nom, tipus, magnitud, mida angular, inici/final, altura màxima i una corba d'altura en V invertida.
- No hi ha filtres al resum. A la finestra, cerca textual i orientació; filtres multiselecció per columna queden pendents. Les targetes fan servir icones SVG pròpies, no fotografies externes.
- El planificador és una banda sobre [`TimeBar.ts`](../../../frontend/src/view/ui/components/TimeBar.ts), no una pantalla nova.
- Vora esquerra/dreta redimensiona; centre desplaça; X elimina i ofereix “Desfer”. Hi ha snapping suau a límits veïns.
- Score 0–100: 0–35 vermell, 35–80 groc, 80–100 verd. Els solapaments usen una trama diferent del color de qualitat.
- El trànsit pel meridià es mostra amb un diamant i hora; només avisa.
- “Afegir al pla” té la mateixa semàntica des de picking, cerca, fitxa, constel·lació i recomanacions.
- “Suggerir planificació” crea una proposta determinista i editable; mai controla equips físics.

## Objectiu

Completar la vertical de «“el millor d'aquesta nit” i planificador» de punta a punta, mantenint la separació de responsabilitats, contractes tipats i integració amb el renderer Three.js sense anticipar capacitats posteriors.

## Dependències

**Depèn de:**
- [Pas 31.1 — Consulta espacial d'objectes visibles](../completat/pas31.1-consulta-espacial-visibilitat.md)
- [Pas 5.1](pas5.1-cataleg-estellar-simbad.md)
- [Pas 22 — Trajectòries i visibilitat sobre l'horitzó real](../completat/pas22-trajectories-visibilitat.md)
- [Pas 23 — Constel·lacions IAU, traçat de referència i documents d'usuari](../completat/pas23-constellacions.md)

**En depenen:**
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md)
- [Pas 38 — Homologació final, recuperació i rendiment](pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** - Temps: [`TimeBar.ts`](../../../frontend/src/view/ui/components/TimeBar.ts) i [`astronomical_event_contracts.ts`](../../../frontend/src/contracts/astronomical_event_contracts.ts).
- Selecció/cerca: [`CelestialSelectionController.ts`](../../../frontend/src/application/CelestialSelectionController.ts), [`SearchWidget.ts`](../../../frontend/src/view/ui/components/SearchWidget.ts) i [`SearchPanel.ts`](../../../frontend/src/view/ui/panels/SearchPanel.ts).
- Visibilitat: [`apparent_trajectory.py`](../../../backend/src/terralab3d/application/apparent_trajectory.py) i [`horizon_coordinator.py`](../../../backend/src/terralab3d/application/horizon_coordinator.py).
- Persistència: [`persistence.py`](../../../backend/src/terralab3d/application/ports/persistence.py).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Observador + nit + sectors → consulta de catàleg del pas 31.1 → franges confirmades pel motor del pas 22.1 → puntuació i filtres → rànquing del panell o planificació sobre totes les franges → pla persistent → deltes de blocs → banda temporal.

La primera iteració consulta una nit de referència limitada pel Sol a −18° amb el càlcul solar aproximat existent. Preselecciona els Messier i els objectes de cel profund amb magnitud V coneguda fins a 10,5. Només presenta franges de deu minuts o més. El rànquing combina altura màxima mostrejada (50 %), durada fins a 120 minuts (30 %) i magnitud V (20 %); no s'inventa cap magnitud desconeguda. Aquesta puntuació és una priorització inicial, no una estimació fotomètrica. L'horitzó astronòmic de reserva es mostra quan no es disposa de terreny aplicable.

## Errors, cancel·lació i recursos

- Canviar nit, ubicació o filtres cancel·la càlculs obsolets; el pla no canvia fins que una revisió nova és vàlida.
- Objectes sense magnitud o mida declaren el camp desconegut i no inventen valors; la política de score documenta el tractament.
- Un drag es pot cancel·lar i reverteix a l'últim model vàlid. Undo és acotat i no sobreviu a migracions incompatibles.
- Workers, timers, listeners i previews es disposen en tancar el panell o substituir la nit.

## Tasques

- [x] La UI ja disposa de barra temporal, picking, fitxa/selecció i cerca.
- [x] El pas 22 defineix la visibilitat comuna contra l'horitzó real.
- [x] Connectar el panell inicial amb recomanacions NGC/IC, filtre d'orientació, SVG per tipus i acció de centrar.
- [ ] Definir nit astronòmica, candidat, score explicable i model versionat de pla/bloc.
- [ ] Calcular candidats i sèries d'altura des del pas 22 amb límits de catàleg, cache i cancel·lació.
- [x] Implementar panell plegable, targetes i «Més…» amb rànquing cercable i filtre d'orientació. [Proves de la finestra compartida](../../evidencies/pas33/validacio-cercador.md).
- [ ] Afegir gràfic en V invertida i filtres multiselecció combinables.
- [ ] Afegir la banda a TimeBar amb drag de centre/vores, X, Desfer, snapping i feedback en temps real.
- [ ] Calcular i renderitzar qualitat, trama de solapament i marca de meridià sense confondre semàntiques.
- [ ] Connectar “Afegir al pla” a tots els punts d'entrada amb una única comanda.
- [ ] Implementar suggeriment determinista sota restriccions i persistència/migració del pla.

## Criteri de sortida

El panell ofereix recomanacions coherents i filtrables i permet construir o suggerir una nit completa a la banda temporal; totes les operacions són editables, persistents i mantenen feedback fluid.

## Proves i evidències obligatòries

- [x] [Panell inicial amb OpenNGC, canvi de sector i centrat a Chromium](../../evidencies/pas31/README.md).

- [ ] Score a llindars 35/80, objectes circumpolars/invisibles i camps desconeguts.
- [ ] Filtres combinats, ordenació estable i rànquing determinista.
- [ ] Drag de vores/centre, snapping, solapaments, X/Desfer i meridià.
- [ ] Persistència, migració, suggeriment automàtic i totes les entrades d'“Afegir al pla”.
- [ ] Accessibilitat per teclat i pressupost durant recalculs continus de temps.
- [ ] Panell amb almenys deu objectes i filtres combinats.
- [ ] Vídeo de moure/redimensionar, solapament, X i Desfer.
- [ ] Captures de score, trama i diamant de meridià.
- [ ] Pla suggerit, reinici i restauració amb les mateixes dades.

## Fora d'abast

Meridian flip mecànic, control de muntures i execució automàtica de captures. La idea relacionada continua a [integració amb muntures](../idees-per-madurar/integracio-amb-muntures.md).

## Instrucció per a Codex

Implementa recomanacions i planificador com una sola vertical sobre el contracte observable del pas 22 i la TimeBar existent. Centralitza “Afegir al pla”, mantén el score determinista i no creïs una pantalla de planificació separada.

## Treball pendent

- [ ] Completar totes les tasques i evidències d'aquest pas abans de tancar el criteri de sortida.
