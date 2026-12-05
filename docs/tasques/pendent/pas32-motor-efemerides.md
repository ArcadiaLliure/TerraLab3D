# Pas 32 — Motor general d'efemèrides

> **Estat:** parcial. **Estat funcional:** parcial. **Origen:** planificat. **Abast vigent:** motor general d'efemèrides, integració observable i persistència associada.

**A `best_today` (parcial):** la consulta per parelles es manté com a API. La descoberta automàtica combina cossos mòbils entre si (sense el Sol, consultat per separat) i amb candidats OpenNGC d'un índex equatorial, sense producte cartesià de catàleg. La trajectòria topocèntrica es mostreja cada 3 hores en blocs de 14 dies, amb refinament fins a 20 s quan es detecta un mínim. Es destaquen aproximacions mòbil–mòbil dins de 3°, solapaments de discos i aproximacions fins a 1° a objectes de cel profund coneguts o brillants. Es poden incloure altres mínims estrets (fins a 0,12°). No es modelen discos OpenNGC ni es garanteix exhaustivitat dels fenòmens curts. Al mínim refinat, comprova cadascun dels dos actors amb el mateix criteri d'horitzó que el pas 22 (limbe superior del cos mòbil o punt OpenNGC). La descoberta automàtica comprova la llum solar a l'instant refinat: descarta aproximacions diürnes i demana prou contrast estimat per a cada actor al crepuscle. Per als cossos mòbils empra la magnitud V segons distància i fase, més l'extinció amb l'altura. Els objectes difusos d'OpenNGC requereixen nit astronòmica perquè la magnitud integrada no garanteix contrast superficial. La regla no s'aplica als trànsits solars. Si no hi ha terreny aplicable, indica el criteri astronòmic. Si manca un cos o un catàleg, es declara. Resten homologació de contactes i casos tangencials, precisió i cobertura amb tots els nuclis. [Proves de descoberta](../../evidencies/pas33/validacio-cercador.md).

## Descripció funcional

L'usuari o qualsevol consumidor demana efemèrides per interval i rep esdeveniments tipats, refinats i ordenats —conjuncions, mínims angulars i ocultacions— amb instant, actors, geometria, qualitat i procedència.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle autoritzat de comportament.

- [U.S. Naval Observatory: definicions del crepuscle](https://aa.usno.navy.mil/faq/RST_defs), consultat per a les etapes segons l'altura solar; els llindars de recomanació són aproximacions de TerraLab3D, no una taula del USNO.

Decisions tancades de referència:
- Es calculen parelles dinàmic↔dinàmic i dinàmic↔estàtic seleccionat; no es generen combinacions estàtic↔estàtic sense canvi temporal útil.
- El motor separa generació de candidats, refinament d'extrems/arrels, classificació i presentació.
- Tots els esdeveniments exposen instant/interval UTC, objectes, separació o magnitud geomètrica, incertesa/resolució, mètode i versions de dades.
- SPICE continua sent la font de geometria dinàmica quan aplica; els observables estàtics usen els catàlegs existents.
- Les consultes són acotades per tipus, objectes, interval i llindars; mai fan productes cartesians globals implícits.

## Objectiu

Completar la vertical de «motor general d'efemèrides» de punta a punta, mantenint la separació de responsabilitats, contractes tipats i integració amb el renderer Three.js sense anticipar capacitats posteriors.

## Dependències

**Depèn de:**
- [Pas 9 — Eclipsis, ocultacions, separacions i trajectòries](../completat/pas9.md)
- [Pas 22 — Trajectòries i visibilitat sobre l'horitzó real](../completat/pas22-trajectories-visibilitat.md)

**En depenen:**
- [Pas 36.1 — Trànsits pel meridià de la Lluna i els planetes](pas36.1-transits-meridia.md)
- [Pas 36.2 — Trànsits davant del Sol i ocultacions lunars](pas36.2-transits-solars-ocultacions.md)
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md)
- [Pas 34 — Miniatures i animacions d'efemèrides](pas34-previsualitzacions-efemerides.md)
- [Pas 36 — Esdeveniments propis de planetes i Lluna](pas36-esdeveniments-objectes.md)
- [Pas 38 — Homologació final, recuperació i rendiment](pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** - Aplicació/ports: [`astronomical_events.py`](../../../backend/src/terralab3d/application/astronomical_events.py) i [`ports/astronomical_events.py`](../../../backend/src/terralab3d/application/ports/astronomical_events.py).
- Eclipsis: [`eclipses/models.py`](../../../backend/src/terralab3d/domain/eclipses/models.py), [`eclipses/calculations.py`](../../../backend/src/terralab3d/domain/eclipses/calculations.py) i [`eclipses/services.py`](../../../backend/src/terralab3d/domain/eclipses/services.py).
- Efemèride: [`spice_adapter.py`](../../../backend/src/terralab3d/infrastructure/adapters/ephemeris/spice_adapter.py).
- Contractes frontend: [`astronomical_event_contracts.ts`](../../../frontend/src/contracts/astronomical_event_contracts.ts).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Consulta validada → resolució d'actors → generació de candidats mostrejats → refinament numèric → classificació geomètrica → llum diürna i visibilitat simultània dels dos actors a l'instant refinat → deduplicació/ordenació → resultats versionats.

## Errors, cancel·lació i recursos

- Intervals o combinacions no suportats fallen abans d'iniciar càlcul.
- La cancel·lació es comprova entre lots i iteracions de refinament; resultats d'una revisió obsoleta no es publiquen.
- Errors/absència de kernel identifiquen l'actor i recurs afectats, sense convertir-se en “cap esdeveniment”.
- Caches de posicions i mostres tenen límits per interval, observador i versions.

## Tasques

- [x] El pas 9 implementa posicions SPICE, mostreig/refinament temporal i resultats d'eclipsi.
- [x] Existeixen models, serveis i ports d'esdeveniments astronòmics.
- [x] Definir jerarquia/union d'esdeveniments, criteris de consulta i errors de validació.
- [x] Extreure del pas 9 primitives comunes de mostreig, bracketing, refinament i separació sense regressar eclipsis.
- [x] Implementar conjunció i mínim de separació per parelles admeses.
- [x] Detectar ocultacions lunars i refinar contactes amb radis aparents i observador explícit. [Abast i proves del Pas 36.2](../../evidencies/pas36.2/validacio-transits-ocultacions.md).
- [ ] Homologar l'abast general d'ocultacions més enllà de la vertical lunar amb el conjunt complet de dades.
- [x] Integrar adaptadors observables estàtics i dinàmics amb caches/versionat.
- [x] Exposar API cancel·lable, paginada/streaming i contractes serialitzables estables.

## Criteri de sortida

Una API comuna retorna de manera reproduïble els tipus suportats, manté la precisió i proves del pas 9 i pot ser consumida sense conèixer SPICE ni el procediment numèric intern.

## Proves i evidències obligatòries

- [ ] Golden fixtures per conjunció, mínim i ocultació, incloent no-esdeveniment.
- [x] Provar vores d'interval, contactes rasants, múltiples mínims, costura angular i refinament als casos coberts. [Proves de mínims](../../../backend/tests/test_ephemeris_events.py) i [de contactes](../../../backend/tests/test_disc_events.py).
- [ ] Compatibilitat dels resultats d'eclipsi del pas 9.
- [x] Provar cancel·lació, paginació, reutilització de memòria cau i absència de consulta cartesiana accidental. [Proves de consulta](../../../backend/tests/test_ephemeris_events.py) i [de descoberta](../../../backend/tests/test_automatic_ephemerides.py).
- [ ] Taula de golden fixtures amb font i tolerància.
- [ ] Proves de regressió completes del pas 9.
- [ ] Traça d'una consulta mixta, paginada i cancel·lada.
- [ ] Mètriques de temps/cache per interval i nombre d'actors.

## Fora d'abast

La UI multipestanya, miniatures, la pestanya específica d'eclipsis i esdeveniments especialitzats per planeta/Lluna.

## Instrucció per a Codex

Generalitza les primitives del pas 9 en un motor tipat i cancel·lable, sense reescriure SPICE ni crear una API per tipus. Limita explícitament actors i intervals i conserva les proves d'eclipsis com a regressió.

## Treball pendent

- [ ] Completar totes les tasques i evidències d'aquest pas abans de tancar el criteri de sortida.
