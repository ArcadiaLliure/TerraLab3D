# Idea — Visió adaptativa de les estrelles amb zoom

> **Estat:** per madurar. Proposta sol·licitada pel propietari l'1 de desembre de 2026; no està implementada ni altera el Pas 5.1.

## Motivació i possible resultat funcional

Explorar les fonts locals més febles en reduir el camp de visió. La proposta situa l'interruptor **Visió adaptativa** dins **Cel → Camp estel·lar**, inicialment desactivat. Quan s'activa, un indicador breu al HUD mostra **Adaptativa · límit visual …** i informa quan s'arriba al límit de les dades locals. El menú configura l'opció; el HUD n'explica l'estat sense afegir un segon comandament.

En camp ample, el llindar parteix de la visibilitat ambiental actual, inclosa la contaminació lumínica/Bortle. En apropar-se amb zoom, el llindar augmentaria gradualment fins al límit de dades realment disponible. Aquesta ajuda d'exploració s'ha d'identificar explícitament: el zoom digital per si sol no equival a augmentar l'obertura d'un instrument. Desactivada, es recupera la resposta física ordinària. La proposta inicial només afecta `eye`; càmera i telescopi mantenen els models instrumentals.

Render, visibilitat i picking compartirien el mateix llindar i transició. L'extinció, l'oclusió pel terreny i la identitat de les fonts es preservarien. Només s'usarien catàlegs locals vàlids, sense estrelles inventades ni consultes TAP en fer zoom. Una biblioteca poc profunda limitaria l'ampliació i el HUD ho indicaria. No es proposa cap corba numèrica com a científicament calibrada.

## Decisions obertes

- [ ] Aprovar ubicació, nom i estat inicial de l'interruptor; validar que el HUD és prou discret.
- [ ] Fixar camp de referència, corba llindar/FOV, transició i magnitud màxima d'exploració amb escenaris comparables.
- [ ] Decidir com conviuen l'ajuda visual, el contrast ambiental i la resposta física sense atribuir propietats òptiques al zoom digital.
- [ ] Fixar pressupost de fonts, memòria, latència i càrrega local progressiva per als tres modes de catàleg.
- [ ] Definir comportament en canvi de catàleg, falta de fotometria, dades insuficients, cancel·lació i reconnexió.

## Fonts i alternatives

Proposta de producte del propietari, sense nova font externa ni nova atribució. Codi inspeccionat: [`SkyPage.ts`](../../../frontend/src/view/ui/drawer_pages/SkyPage.ts), [`ObservationModeController.ts`](../../../frontend/src/application/ObservationModeController.ts), [`StarCoordinator`](../../../backend/src/terralab3d/application/star_coordinator.py) i [`StarFieldRenderer.ts`](../../../frontend/src/view/three/StarFieldRenderer.ts). Cal reutilitzar coordinació científica, recursos persistents, consultes locals i paritat de visibilitat/picking.

Alternativa: continuar amb visió física a ull nu i usar els modes instrumentals per augmentar profunditat. No és necessari alterar aquests modes per validar la proposta adaptativa.

## Relacions amb passos existents

- [Pas 5.1 — catàlegs i integritat](../completat/pas5.1-cataleg-estellar-simbad.md): identitat, disponibilitat, fotometria i profunditat local.
- [Pas 7 — atmosfera i Bortle](../completat/pas7.md): límit ambiental de partida.
- [Pas 19 — modes d'observació](../completat/pas19-modes-optics.md): preservar controls i comportament instrumental.

## Condicions de promoció

- [ ] Abast, criteri de sortida i fora d'abast acordats.
- [ ] Corba i informació de HUD decidides; dades, llicències, cancel·lació i pressupost de recursos resolts.
- [ ] Proves de FOV ampli/reduït, Bortle, fonts visibles/ocultes, picking, cobertura insuficient, canvi de catàleg i memòria definides.
- [ ] Codi i contractes concrets revisats abans d'assignar un pas executable; sense anticipar els passos 7.1, 24 o 25.
