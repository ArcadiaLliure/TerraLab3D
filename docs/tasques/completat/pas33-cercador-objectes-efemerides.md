# Pas 33 — Cercador d'objectes i efemèrides

> **Estat:** completat per ajust d’abast. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** Cerca d’objectes i finestra «Explora el cel»: resums i filtres asíncrons, resultats i centrat conjunt.

## Descripció funcional

Els panells plegables presenten fins a cinc resultats i obren el directori «Explora el cel» a la pestanya corresponent (Nit, Efemèrides o Eclipsis). A les efemèrides els canvis de filtre s’apliquen automàticament; en clicar un resultat es fixa l’hora i s’etiqueten els actors amb seguiment conjunt.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle autoritzat de comportament.

## Objectiu

El cercador ordinari continua operatiu. Els resums plegables obren les pestanyes correctes de «Explora el cel», amb cerca i filtres, paginació i una acció coherent de calendari i centrat de tots els actors. El teclat permet navegar entre pestanyes i tornar al control d’origen.

## Dependències

**Depèn de:**
- [Pas 5.1](pas5.1-cataleg-estellar-simbad.md)
- [Pas 31 — El millor d’aquesta nit](pas31-millor-nit-planificador.md)
- [Pas 32 — Motor general d'efemèrides](pas32-motor-efemerides.md)

**En depenen:**
- [Pas 36.1 — Trànsits pel meridià de la Lluna i els planetes](../pendent/pas36.1-transits-meridia.md)
- [Pas 36.2 — Trànsits davant del Sol i ocultacions lunars](pas36.2-transits-solars-ocultacions.md)
- [Pas 34 — Miniatures i animacions d'efemèrides](pas34-previsualitzacions-efemerides.md)
- [Pas 35 — Pestanya d'eclipsis](pas35-pestanya-eclipsis.md)
- [Pas 36 — Esdeveniments propis de planetes i Lluna](pas36-esdeveniments-objectes.md)
- [Pas 38 — Homologació final, recuperació i rendiment](../pendent/pas38-homologacio-final.md)
- [Pas 31.2](../pendent/pas31.2-planificador-observacio.md)

## Codi existent a reutilitzar

- **Repositori actual:** - Backend: [`search_coordinator.py`](../../../backend/src/terralab3d/application/search_coordinator.py), [`search/indexer.py`](../../../backend/src/terralab3d/domain/search/indexer.py) i [`search/services.py`](../../../backend/src/terralab3d/domain/search/services.py).
- UI: [`SearchWidget.ts`](../../../frontend/src/view/ui/components/SearchWidget.ts), [`SearchPanel.ts`](../../../frontend/src/view/ui/panels/SearchPanel.ts) i [`CelestialSelectionController.ts`](../../../frontend/src/application/CelestialSelectionController.ts).
- Pont: [`bridge_messages.ts`](../../../frontend/src/contracts/bridge_messages.ts) i [`ScienceBridge.ts`](../../../frontend/src/bridge/ScienceBridge.ts).
- Efemèrides: [`astronomical_event_contracts.ts`](../../../frontend/src/contracts/astronomical_event_contracts.ts).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Pestanya i filtres → consulta cancel·lable i paginada → targetes → salt i centrat conjunt.

## Errors, cancel·lació i recursos

- Escriure, canviar filtres o pestanya cancel·la la revisió anterior; una resposta tardana no substitueix resultats vigents.
- Un error del motor d'efemèrides no trenca la cerca d'objectes i conserva el context per reintentar.
- Llistes virtualitzades i subscripcions tenen límits i es disposen en tancar el panell.

## Tasques

- [x] Precarregar els resums, agrupar els controls a la finestra i aplicar canvis de filtre sense botó a la pestanya d’efemèrides.
- [x] Enllaçar targeta, salt al temps, punt mitjà i etiquetes separades; incloure M45 via l’annex d’OpenNGC, separat de Maia.

## Criteri de sortida

El cercador ordinari continua operatiu. Els resums plegables obren les pestanyes correctes de «Explora el cel», amb cerca i filtres, paginació i una acció coherent de calendari i centrat de tots els actors. El teclat permet navegar entre pestanyes i tornar al control d’origen.

## Proves i evidències obligatòries

- [x] Comprovar cerca, canvi de pestanya, teclat i retorn de focus, un únic salt i seguiment conjunt. [Validació del directori amb Chromium](../../evidencies/pas33/validacio-cercador.md).
- [x] Verificar els àlies M45 i Plèiades en una finestra de dos anys, i que Maia retorna una efemèride diferent. [Prova de navegador](../../evidencies/pas33/validacio-pleiades.md).
- [x] Comprovar que una resposta d’un perfil d’horitzó substituït no es publica. [Regressions](../../../backend/tests/test_automatic_ephemerides.py).

## Fora d'abast

«Afegir al pla» i la seva prova d’extrem a extrem pertanyen al [Pas 31.2](../pendent/pas31.2-planificador-observacio.md). El vídeo duplicava un recorregut automatitzat. L’auditoria amb lector de pantalla, scroll i cues asíncrones forma part de la matriu transversal del [Pas 38](../pendent/pas38-homologacio-final.md).

## Instrucció per a Codex

Conserva el criteri de sortida i executa les regressions en tocar aquesta vertical. No incorporis les ampliacions fora d’abast com si fossin part del lliurament actual.

## Treball pendent

Cap dins l’abast tancat. Vegeu «Fora d’abast» per al destí de les ampliacions i de l’homologació.
