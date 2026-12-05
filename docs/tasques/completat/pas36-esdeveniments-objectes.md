# Pas 36 — Esdeveniments propis de planetes i Lluna

> **Estat:** completat per ajust d’abast. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** Properes fites per cos: quatre fases i àpsides lunars, oposicions i màximes elongacions aplicables.

## Descripció funcional

La fitxa de la Lluna i dels planetes aplicables presenta fins a vuit fites en 365 dies de simulació. Les fites són geocèntriques i no certifiquen la visibilitat local.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle autoritzat de comportament.

## Objectiu

La fitxa mostra les fites geocèntriques aplicables al cos i permet saltar a l’instant. Les quatre fases, els àpsides i les fites planetàries de referència passen les toleràncies documentades; no s’hi pressuposa visibilitat local.

## Dependències

**Depèn de:**
- [Pas 32 — Motor general d'efemèrides](pas32-motor-efemerides.md)
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md)

**En depenen:**
- [Pas 38 — Homologació final, recuperació i rendiment](../pendent/pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** - Efemèride: [`spice_adapter.py`](../../../backend/src/terralab3d/infrastructure/adapters/ephemeris/spice_adapter.py), [`astronomical_events.py`](../../../backend/src/terralab3d/application/astronomical_events.py) i [`solar_system/calculations.py`](../../../backend/src/terralab3d/domain/solar_system/calculations.py).
- Model solar: [`solar_system/models.py`](../../../backend/src/terralab3d/domain/solar_system/models.py) i [`solar_system/catalog.py`](../../../backend/src/terralab3d/domain/solar_system/catalog.py).
- Fitxa: [`InspectionModelBuilder.ts`](../../../frontend/src/application/InspectionModelBuilder.ts) i [`CelestialSelectionController.ts`](../../../frontend/src/application/CelestialSelectionController.ts).
- Contractes: [`astronomical_event_contracts.ts`](../../../frontend/src/contracts/astronomical_event_contracts.ts).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Fitxa del cos → tipus aplicables → SPICE i refinament → llista UTC i salt.

## Errors, cancel·lació i recursos

- Canviar de selecció cancel·la la consulta i no mostra resultats del cos anterior.
- Cos/tipus no aplicable produeix absència tipada; recurs SPICE absent és un error accionable.
- Cache i workers es limiten per cos/finestra i es netegen en canviar versions de kernel.

## Tasques

- [x] SPICE calcula posicions de planetes i Lluna i el pas 32 aporta primitives d'efemèrides.
- [x] La UI disposa d'un model de fitxa/inspecció i del patró “anar a la data”.
- [x] Definir aplicabilitat, DTOs i convencions geomètriques per cada tipus.
- [x] Implementar oposicions i màximes elongacions amb bracketing/refinament del pas 32.
- [x] Implementar fases lunars i perigeu/apogeu amb definicions i centres de referència explícits.
- [x] Exposar consulta “propers N” cancel·lable, cacheada per cos/interval/versions.
- [x] Afegir cards lazy a la fitxa amb icona, valor, estat buit/error i “anar a la data”.

## Criteri de sortida

La fitxa mostra les fites geocèntriques aplicables al cos i permet saltar a l’instant. Les quatre fases, els àpsides i les fites planetàries de referència passen les toleràncies documentades; no s’hi pressuposa visibilitat local.

## Proves i evidències obligatòries

- [x] Verificar les fases USNO, l’oposició de Mart i les regressions DE440s per a elongacions i àpsides. [Taula de fites i toleràncies](../../evidencies/pas32/validacio-efemerides.md#fites-contrastades).
- [x] Comprovar paginació i ordre al [backend](../../../backend/tests/test_ephemeris_events.py) i salt a una fita lunar al [navegador](../../../frontend/src/tests/ephemeris_query.browser.mjs).

## Fora d'abast

La segona captura i el vídeo no afegeixen cap criteri a la prova de la fitxa. L’oracle minut a minut d’elongacions i àpsides, nuclis addicionals i recorreguts de canvi ràpid de cos es concentren al [Pas 38](../pendent/pas38-homologacio-final.md).

## Instrucció per a Codex

Conserva el criteri de sortida i executa les regressions en tocar aquesta vertical. No incorporis les ampliacions fora d’abast com si fossin part del lliurament actual.

## Treball pendent

Cap dins l’abast tancat. Vegeu «Fora d’abast» per al destí de les ampliacions i de l’homologació.
