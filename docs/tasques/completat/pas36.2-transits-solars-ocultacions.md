# Pas 36.2 — Trànsits davant del Sol i ocultacions lunars

> **Estat:** completat per ajust d’abast. **Estat funcional:** observable. **Origen:** correcció d'abast acordada amb Manel. **Abast vigent:** Trànsits de Mercuri i Venus davant del Sol i ocultacions de planetes o estrelles brillants per la Lluna.

## Descripció funcional

El directori cerca trànsits solars de Mercuri i Venus i ocultacions de planetes o estrelles brillants per la Lluna. Els contactes es calculen des de l’observador. Els trànsits conserven la visibilitat diürna; per defecte els trams d’ocultació exigeixen contrast suficient. La cerca geomètrica avançada pot recuperar els contactes sense contrast verificat.

## Fonts a consultar

- [NASA/GSFC, catàleg de trànsits de Mercuri](https://eclipse.gsfc.nasa.gov/transit/catalog/MercuryCatalog.html) i [catàleg de Venus](https://eclipse.gsfc.nasa.gov/transit/catalog/VenusCatalog.html): consultats per identificar casos de referència; les hores publicades són geocèntriques i no s'han d'usar com a contactes locals.
- [British Astronomical Association, ocultació de Saturn del 21 d'agost de 2024](https://britastro.org/2024/observers-challenge-a-lunar-occultation-of-saturn-on-2024-august-21): consultada com a referència de prediccions locals; contrast numèric pendent.
- [IOTA-ES, ocultacions lunars de planetes](https://www.iota-es.de/moon/moon_occ_plan.html): catàleg de prediccions i enllaços consultats, sense importar dades externes.

## Objectiu

Els dos tipus tenen contactes i trams visibles des de l’observador. Els trànsits poden ser diürns. Les ocultacions sense prou contrast solar no entren al resum; es poden consultar explícitament en el mode geomètric avançat. La selecció salta a una fase visible i manté el seguiment coherent.

## Dependències

**Depèn de:**
- [Pas 22 — Trajectòries i visibilitat sobre l'horitzó real](../completat/pas22-trajectories-visibilitat.md).
- [Pas 32 — Motor general d'efemèrides](pas32-motor-efemerides.md).
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md).

**En depenen:**
- [Pas 38 — Homologació final](../pendent/pas38-homologacio-final.md).

## Codi existent a reutilitzar

- **Repositori actual:** [posicions aparents](../../../backend/src/terralab3d/application/observable_positions.py), [descoberta automàtica](../../../backend/src/terralab3d/application/automatic_ephemerides.py), [esdeveniments per parella](../../../backend/src/terralab3d/application/ephemeris_events.py), [perfil d'horitzó](../../../backend/src/terralab3d/application/apparent_trajectory.py) i [refinament temporal](../../../backend/src/terralab3d/domain/eclipses/temporal.py). La descoberta actual presenta solapaments al mínim angular; no prendre'n l'etiqueta com a substitut dels contactes.
- **Interfície:** [contractes d'efemèrides](../../../frontend/src/contracts/ephemeris_query_contracts.ts) i [finestra compartida](../../../frontend/src/view/ui/components/SkyDiscovery.ts).
- **Projectes de referència:** només contrast científic amb les fonts citades; sense copiar codi ni redistribuir catàlegs.

## Flux tècnic

Actors i interval → geometria topocèntrica → contactes → horitzó i contrast → trams visibles i salt.

## Errors, cancel·lació i recursos

Distingir «cap fenomen visible» de cobertura parcial o absent. Cancel·lar per canvi d'observador, perfil, dates o tancament; descartar respostes obsoletes. Fer la cerca en lots fora del render i reutilitzar només geometria que no depengui del perfil actual del terreny. No afegir dependències externes en temps d'execució.

## Tasques

- [x] Calcular contactes i trams per observador, filtrar relleu i contrast i separar els trànsits solars de les ocultacions.
- [x] Integrar cerca per tipus, detall de contactes i acció de salt temporal.

## Criteri de sortida

Els dos tipus tenen contactes i trams visibles des de l’observador. Els trànsits poden ser diürns. Les ocultacions sense prou contrast solar no entren al resum; es poden consultar explícitament en el mode geomètric avançat. La selecció salta a una fase visible i manté el seguiment coherent.

## Proves i evidències obligatòries

- [x] Contrastar Mercuri, Venus i Saturn i exercitar 51 Psc i 44 Cap, carenes i contrast diürn/nocturn. [Contrast de trànsits i ocultacions](../../evidencies/pas36.2/validacio-transits-ocultacions.md).
- [x] Provar contactes, cancel·lació i canvi de temps a les [proves de discos](../../../backend/tests/test_disc_events.py) i [Chromium](../../../frontend/src/tests/disc_events.browser.mjs).

## Fora d'abast

El contrast topocèntric extern amb el mateix lloc i conveni de contacte, i l’homologació conjunta amb DEM i biblioteca estel·lar reals passen al [Pas 38](../pendent/pas38-homologacio-final.md). No se certifica aquí precisió observacional absoluta. El trànsit pel meridià és el Pas 36.1, independent.

## Instrucció per a Codex

Conserva el criteri de sortida i executa les regressions en tocar aquesta vertical. No incorporis les ampliacions fora d’abast com si fossin part del lliurament actual.

## Treball pendent

Cap dins l’abast tancat. Vegeu «Fora d’abast» per al destí de les ampliacions i de l’homologació.
