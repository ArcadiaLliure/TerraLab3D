# Pas 34 — Previsualització de discos d’efemèrides

> **Estat:** completat per ajust d’abast. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** Previsualització geomètrica estàtica i animada de discos SPICE sota demanda, no reproducció de l’escena completa.

## Descripció funcional

Una efemèride amb geometria de discos ofereix una previsualització estàtica o una seqüència curta de nou mostres, en un context Three.js aïllat. No s’hi renderitzen estrelles, textures, horitzó ni ombra terrestre en un eclipsi lunar.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle autoritzat de comportament.

## Objectiu

Quan hi ha geometria de disc, «Previsualitza» o «Reprodueix» ofereixen un enquadrament esfèric aïllat, estàtic o animat, sense modificar el rellotge, la càmera ni la selecció habituals. Els resultats sense geometria no anuncien la previsualització.

## Dependències

**Depèn de:**
- [Pas 32 — Motor general d'efemèrides](pas32-motor-efemerides.md)
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md)

**En depenen:**
- [Pas 35 — Pestanya d'eclipsis](pas35-pestanya-eclipsis.md)
- [Pas 38 — Homologació final, recuperació i rendiment](../pendent/pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** - Escena: [`ThreeSceneHostImpl.ts`](../../../frontend/src/view/three/ThreeSceneHostImpl.ts), [`RenderLoopImpl.ts`](../../../frontend/src/view/three/RenderLoopImpl.ts) i [`CameraRigImpl.ts`](../../../frontend/src/view/three/CameraRigImpl.ts).
- Exportació: [`ports/imaging.py`](../../../backend/src/terralab3d/application/ports/imaging.py) i [`imaging_export/adapter.py`](../../../backend/src/terralab3d/infrastructure/adapters/imaging_export/adapter.py).
- Contractes: [`astronomical_event_contracts.ts`](../../../frontend/src/contracts/astronomical_event_contracts.ts).
- Models visuals: [`InspectionModelBuilder.ts`](../../../frontend/src/application/InspectionModelBuilder.ts).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Efemèride amb discos → geometria i enquadrament → escena Three.js aïllada → vista fixa o seqüència sota demanda.

## Errors, cancel·lació i recursos

La manca de geometria no bloqueja la targeta. La presentació es calcula sota demanda i es disposa sense tocar els recursos de l’escena principal.

## Tasques

- [x] Enquadrar els discos amb geometria SPICE; pausar o reproduir la seqüència en la vista aïllada.
- [x] Mantenir una memòria cau acotada i no modificar l’escena principal.

## Criteri de sortida

Quan hi ha geometria de disc, «Previsualitza» o «Reprodueix» ofereixen un enquadrament esfèric aïllat, estàtic o animat, sense modificar el rellotge, la càmera ni la selecció habituals. Els resultats sense geometria no anuncien la previsualització.

## Proves i evidències obligatòries

- [x] Provar framing esfèric i casos extrems, acció estàtica i animada. [Captura de discos aparents](../../evidencies/pas34/parella-geometria.webp).
- [x] Verificar els botons de detall i la invariància temporal amb [la prova del directori](../../../frontend/src/tests/ephemeris_query.browser.mjs) i [les proves del frontend](../../../frontend/src/tests/ephemeris_preview.test.ts).

## Fora d'abast

Una miniatura automàtica per fila, l’escena científica completa i una llista virtualitzada són una ampliació, no requisits per al detall de discos: [Dossier de miniatures científiques](../idees-per-madurar/miniatures-cientifiques-efemerides.md). La recuperació WebGL i el rendiment de la vista existent es proven al [Pas 38](../pendent/pas38-homologacio-final.md).

## Instrucció per a Codex

Conserva el criteri de sortida i executa les regressions en tocar aquesta vertical. No incorporis les ampliacions fora d’abast com si fossin part del lliurament actual.

## Treball pendent

Cap dins l’abast tancat. Vegeu «Fora d’abast» per al destí de les ampliacions i de l’homologació.
