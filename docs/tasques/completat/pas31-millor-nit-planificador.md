# Pas 31 — El millor d’aquesta nit

> **Estat:** completat per ajust d’abast. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** El millor d’aquesta nit: resum de cinc objectes i rànquing complet cercable.

## Descripció funcional

A Cel, un panell plegable presenta les cinc recomanacions inicials. «Més…» mostra tot el rànquing elegible, amb cerca per fragments i filtre d’orientació. Les targetes indiquen franges estimades i usen avatars SVG per tipus. Clicar centra l’objecte sense canviar l’hora. «Actualitza» repeteix la nit amb la ubicació i l’instant vigents.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle autoritzat de comportament.

## Objectiu

Amb OpenNGC disponible, el panell plegable mostra les cinc primeres recomanacions, orientació a la finestra, franges i icones per tipus. «Més…» dona accés al rànquing cercable per fragments. Clicar centra l’objecte sense canviar l’hora, i «Actualitza» repeteix la consulta des del context vigent.

## Dependències

**Depèn de:**
- [Pas 31.1 — Consulta espacial d'objectes visibles](../completat/pas31.1-consulta-espacial-visibilitat.md)
- [Pas 22 — Trajectòries i visibilitat sobre l'horitzó real](../completat/pas22-trajectories-visibilitat.md)
- [Pas 23 — Constel·lacions IAU, traçat de referència i documents d'usuari](../completat/pas23-constellacions.md)

**En depenen:**
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md)
- [Pas 38 — Homologació final, recuperació i rendiment](../pendent/pas38-homologacio-final.md)
- [Pas 31.2](../pendent/pas31.2-planificador-observacio.md)

## Codi existent a reutilitzar

- **Repositori actual:** - Temps: [`TimeBar.ts`](../../../frontend/src/view/ui/components/TimeBar.ts) i [`astronomical_event_contracts.ts`](../../../frontend/src/contracts/astronomical_event_contracts.ts).
- Selecció/cerca: [`CelestialSelectionController.ts`](../../../frontend/src/application/CelestialSelectionController.ts), [`SearchWidget.ts`](../../../frontend/src/view/ui/components/SearchWidget.ts) i [`SearchPanel.ts`](../../../frontend/src/view/ui/panels/SearchPanel.ts).
- Visibilitat: [`apparent_trajectory.py`](../../../backend/src/terralab3d/application/apparent_trajectory.py) i [`horizon_coordinator.py`](../../../backend/src/terralab3d/application/horizon_coordinator.py).
- Persistència: [`persistence.py`](../../../backend/src/terralab3d/application/ports/persistence.py).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Observador i nit → consulta espacial (Pas 31.1) → franges del motor compartit → rànquing → targetes paginades.

## Errors, cancel·lació i recursos

Les revisions antigues no substitueixen la consulta vigent. La magnitud o la mida que manquen no s’inventen. L’horitzó astronòmic de reserva s’etiqueta.

## Tasques

- [x] Calcular la nit i les franges amb l’horitzó compartit i retornar un rànquing determinista.
- [x] Implementar resum plegable, targetes, SVG, centrat i directori cercable amb filtre d’orientació.

## Criteri de sortida

Amb OpenNGC disponible, el panell plegable mostra les cinc primeres recomanacions, orientació a la finestra, franges i icones per tipus. «Més…» dona accés al rànquing cercable per fragments. Clicar centra l’objecte sense canviar l’hora, i «Actualitza» repeteix la consulta des del context vigent.

## Proves i evidències obligatòries

- [x] Verificar rànquing, oclusió, límits i cancel·lació en les [proves del motor](../../../backend/tests/test_tonight_recommendations_step31.py). [Prova de recomanacions amb OpenNGC](../../evidencies/pas31/README.md).
- [x] Comprovar al navegador el rànquing cercable, fragments de nom i centre de la targeta. [Captura i recorregut](../../evidencies/pas33/validacio-cercador.md).

## Fora d'abast

La banda editable, «Afegir al pla», l’edició, el suggeriment, el gràfic d’altura i les restriccions combinables del pla queden al [Pas 31.2](../pendent/pas31.2-planificador-observacio.md). Les targetes no anuncien que aquestes accions ja existeixen.

## Instrucció per a Codex

Conserva el criteri de sortida i executa les regressions en tocar aquesta vertical. No incorporis les ampliacions fora d’abast com si fossin part del lliurament actual.

## Treball pendent

Cap dins l’abast tancat. Vegeu «Fora d’abast» per al destí de les ampliacions i de l’homologació.
