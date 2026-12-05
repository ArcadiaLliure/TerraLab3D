# Pas 31.2 — Planificador d’observació

> **Estat:** pendent. **Estat funcional:** no implementat. **Origen:** separació del Pas 31 en la revisió d’abast. **Abast vigent:** confecció i persistència d’un pla editable a la barra temporal.

## Descripció funcional

L’usuari afegeix objectes a un pla integrat a la barra temporal, mou i redimensiona blocs, veu qualitat, solapaments i trànsits de meridià, desfà eliminacions i pot generar una proposta automàtica editable. El panell de recomanacions i la cerca avançada ja funcionen sense el planificador.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle autoritzat de comportament.

Decisions tancades de referència:
- “El millor d'aquesta nit” és un panell lateral, obert des d'una targeta compacta a la dreta sobre el bloc de capes; no forma part del quadre de cerca.
- Cada resultat mostra nom, tipus, magnitud, mida angular, inici/final, altura màxima i una corba d'altura en V invertida.
- No hi ha filtres al resum; les restriccions combinables s’apliquen al pla i només als seus candidats.
- El planificador és una banda sobre [`TimeBar.ts`](../../../frontend/src/view/ui/components/TimeBar.ts), no una pantalla nova.
- Vora esquerra/dreta redimensiona; centre desplaça; X elimina i ofereix “Desfer”. Hi ha snapping suau a límits veïns.
- Score 0–100: 0–35 vermell, 35–80 groc, 80–100 verd. Els solapaments usen una trama diferent del color de qualitat.
- El trànsit pel meridià es mostra amb un diamant i hora; només avisa.
- “Afegir al pla” té la mateixa semàntica des de picking, cerca, fitxa, constel·lació i recomanacions.
- “Suggerir planificació” crea una proposta determinista i editable; mai controla equips físics.

## Objectiu

Construir o suggerir una nit completa amb totes les franges calculades pel motor compartit, sense limitar-la als cinc primers del rànquing.

## Dependències

**Depèn de:**
- [Pas 31: recomanacions](../completat/pas31-millor-nit-planificador.md)
- [Pas 31.1: consulta espacial](../completat/pas31.1-consulta-espacial-visibilitat.md)
- [Pas 33: Explora el cel](../completat/pas33-cercador-objectes-efemerides.md)

**En depenen:**
- [Pas 38: homologació final](pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** - Temps: [`TimeBar.ts`](../../../frontend/src/view/ui/components/TimeBar.ts) i [`astronomical_event_contracts.ts`](../../../frontend/src/contracts/astronomical_event_contracts.ts).
- Selecció/cerca: [`CelestialSelectionController.ts`](../../../frontend/src/application/CelestialSelectionController.ts), [`SearchWidget.ts`](../../../frontend/src/view/ui/components/SearchWidget.ts) i [`SearchPanel.ts`](../../../frontend/src/view/ui/panels/SearchPanel.ts).
- Visibilitat: [`apparent_trajectory.py`](../../../backend/src/terralab3d/application/apparent_trajectory.py) i [`horizon_coordinator.py`](../../../backend/src/terralab3d/application/horizon_coordinator.py).
- Persistència: [`persistence.py`](../../../backend/src/terralab3d/application/ports/persistence.py).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Observador, nit i filtres → totes les franges confirmades dels candidats → score i restriccions → pla persistent → actualització incremental de blocs i banda temporal.

## Errors, cancel·lació i recursos

- Canviar nit, ubicació o filtres cancel·la càlculs obsolets; el pla no canvia fins que una revisió nova és vàlida.
- Objectes sense magnitud o mida declaren el camp desconegut i no inventen valors; la política de score documenta el tractament.
- Un drag es pot cancel·lar i reverteix a l'últim model vàlid. Undo és acotat i no sobreviu a migracions incompatibles.
- Workers, timers, listeners i previews es disposen en tancar el panell o substituir la nit.

## Tasques

- [x] La UI ja disposa de barra temporal, picking, fitxa/selecció i cerca.
- [x] El pas 22 defineix la visibilitat comuna contra l'horitzó real.
- [ ] Definir nit astronòmica, candidat, score explicable i model versionat de pla/bloc.
- [ ] Afegir gràfic en V invertida i filtres multiselecció combinables.
- [ ] Afegir la banda a TimeBar amb drag de centre/vores, X, Desfer, snapping i feedback en temps real.
- [ ] Calcular i renderitzar qualitat, trama de solapament i marca de meridià sense confondre semàntiques.
- [ ] Connectar “Afegir al pla” a tots els punts d'entrada amb una única comanda.
- [ ] Implementar suggeriment determinista sota restriccions i persistència/migració del pla.

## Criteri de sortida

Es pot construir o suggerir una nit completa, editar blocs i recuperar el mateix pla en reiniciar. «Afegir al pla» funciona amb la mateixa comanda des del cel, la cerca, la fitxa, una constel·lació o un resultat d’Explora el cel.

## Proves i evidències obligatòries

- [x] [Panell inicial amb OpenNGC, canvi de sector i centrat a Chromium](../../evidencies/pas31/README.md).

- [ ] Score a llindars 35/80, objectes circumpolars/invisibles i camps desconeguts.
- [ ] Filtres combinats, ordenació estable i rànquing determinista.
- [ ] Drag de vores/centre, snapping, solapaments, X/Desfer i meridià.
- [ ] Persistència, migració, suggeriment automàtic i totes les entrades d'“Afegir al pla”.
- [ ] Accessibilitat per teclat i pressupost durant recalculs continus de temps.
- [ ] Vídeo de moure/redimensionar, solapament, X i Desfer.
- [ ] Captures de score, trama i diamant de meridià.
- [ ] Pla suggerit, reinici i restauració amb les mateixes dades.

## Fora d'abast

Meridian flip mecànic, control de muntures i execució automàtica de captures. La idea relacionada continua a [integració amb muntures](../idees-per-madurar/integracio-amb-muntures.md).

## Instrucció per a Codex

Implementa la banda del planificador sobre el motor de franges existent; no recalculis el rànquing ni limitis la proposta al resum. Centralitza “Afegir al pla”, mantén el score determinista i no creïs una pantalla de planificació separada.

## Treball pendent

Implementar i verificar la banda editable i la persistència. El pas no consisteix a refer el panell ni el directori ja lliurats.
