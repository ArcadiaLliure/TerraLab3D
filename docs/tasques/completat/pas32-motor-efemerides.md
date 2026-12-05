# Pas 32 — Motor general d'efemèrides

> **Estat:** completat per ajust d’abast. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** Motor de mínims i conjuncions topocèntriques, amb cerca per parelles o descoberta, visibilitat i paginació.

## Descripció funcional

El motor calcula aproximacions entre cossos mòbils i entre cossos mòbils i el catàleg OpenNGC. L’altura i l’azimut dels participants a l’instant refinat es contrasten amb l’horitzó local. L’absència de relleu verificat no es presenta com a cobertura real.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle autoritzat de comportament.

- [U.S. Naval Observatory: definicions del crepuscle](https://aa.usno.navy.mil/faq/RST_defs), consultat per a les etapes segons l'altura solar; els llindars de recomanació són aproximacions de TerraLab3D, no una taula del USNO.

## Objectiu

La consulta valida interval i cossos, retorna mínims refinats i conjuncions UTC, filtra amb l’horitzó compartit i estima el contrast per llum solar. Un cos sense nucli no invalida els altres; el resultat és cancel·lable i paginat. Els contactes especialitzats es lliuren als passos 35 i 36.2.

## Dependències

**Depèn de:**
- [Pas 9 — Eclipsis, ocultacions, separacions i trajectòries](../completat/pas9.md)
- [Pas 22 — Trajectòries i visibilitat sobre l'horitzó real](../completat/pas22-trajectories-visibilitat.md)

**En depenen:**
- [Pas 36.1 — Trànsits pel meridià de la Lluna i els planetes](../pendent/pas36.1-transits-meridia.md)
- [Pas 36.2 — Trànsits davant del Sol i ocultacions lunars](pas36.2-transits-solars-ocultacions.md)
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md)
- [Pas 34 — Miniatures i animacions d'efemèrides](pas34-previsualitzacions-efemerides.md)
- [Pas 36 — Esdeveniments propis de planetes i Lluna](pas36-esdeveniments-objectes.md)
- [Pas 38 — Homologació final, recuperació i rendiment](../pendent/pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** - Aplicació/ports: [`astronomical_events.py`](../../../backend/src/terralab3d/application/astronomical_events.py) i [`ports/astronomical_events.py`](../../../backend/src/terralab3d/application/ports/astronomical_events.py).
- Eclipsis: [`eclipses/models.py`](../../../backend/src/terralab3d/domain/eclipses/models.py), [`eclipses/calculations.py`](../../../backend/src/terralab3d/domain/eclipses/calculations.py) i [`eclipses/services.py`](../../../backend/src/terralab3d/domain/eclipses/services.py).
- Efemèride: [`spice_adapter.py`](../../../backend/src/terralab3d/infrastructure/adapters/ephemeris/spice_adapter.py).
- Contractes frontend: [`astronomical_event_contracts.ts`](../../../frontend/src/contracts/astronomical_event_contracts.ts).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Interval, actors i observador → mostreig SPICE i OpenNGC → refinament → filtre d’horitzó i contrast → resultats paginats.

## Errors, cancel·lació i recursos

- Intervals o combinacions no suportats fallen abans d'iniciar càlcul.
- La cancel·lació es comprova entre lots i iteracions de refinament; resultats d'una revisió obsoleta no es publiquen.
- Errors/absència de kernel identifiquen l'actor i recurs afectats, sense convertir-se en “cap esdeveniment”.
- Caches de posicions i mostres tenen límits per interval, observador i versions.

## Tasques

- [x] Distingir cerca per parelles i descoberta mòbil–mòbil i mòbil–OpenNGC, amb refinament i versions.
- [x] Filtrar amb horitzó i contrast solar, reutilitzar els blocs i cancel·lar una revisió substituïda.

## Criteri de sortida

La consulta valida interval i cossos, retorna mínims refinats i conjuncions UTC, filtra amb l’horitzó compartit i estima el contrast per llum solar. Un cos sense nucli no invalida els altres; el resultat és cancel·lable i paginat. Els contactes especialitzats es lliuren als passos 35 i 36.2.

## Proves i evidències obligatòries

- [x] Provar mínims, arrels falses, conjuncions, ocultacions de referència, paginació i nuclis absents. [Casos SPICE amb toleràncies](../../evidencies/pas32/validacio-efemerides.md).
- [x] Verificar visibilitat de tots dos actors, canvi d’horitzó, paginació i supressió de respostes obsoletes a [les proves de descoberta](../../../backend/tests/test_automatic_ephemerides.py).

## Fora d'abast

Les regressions amb tots els nuclis, toleràncies de fenòmens tangencials i pressupostos de rendiment es verifiquen al [Pas 38](../pendent/pas38-homologacio-final.md). Un cens geomètric general d’ocultacions alienes a la Lluna no forma part del motor lliurat: [Dossier d’ocultacions avançades](../idees-per-madurar/ocultacions-avancades.md).

## Instrucció per a Codex

Conserva el criteri de sortida i executa les regressions en tocar aquesta vertical. No incorporis les ampliacions fora d’abast com si fossin part del lliurament actual.

## Treball pendent

Cap dins l’abast tancat. Vegeu «Fora d’abast» per al destí de les ampliacions i de l’homologació.
