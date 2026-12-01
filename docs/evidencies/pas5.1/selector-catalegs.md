# Selector SIMBAD, Gaia i Combinat

Fita de l'1 de desembre de 2026 a `simbad_stars`, posterior a `28fa1e1`, sobre l'origen `cd816278483970dff98cecf7eb6f9eba8cc46054`. Aplica l'aclariment del propietari: tres opcions en un combo, Baixar dins les files SIMBAD i Gaia, i Combinat inicial quan hi ha tots dos catàlegs locals vàlids. Substitueix la política anterior de SIMBAD exclusiu. No s'han descarregat de nou els catàlegs ni s'han afegit dades privades al repositori.

## Comportament verificat

| Catàlegs locals vàlids | Mode inicial |
|---|---|
| SIMBAD i Gaia | Combinat |
| Només SIMBAD | SIMBAD |
| Només Gaia | Gaia |
| Cap | Camp buit, Baixar disponible |

Les quatre disponibilitats tenen proves backend amb adaptadors i fitxers temporals. El navegador real treballa amb tots dos catàlegs instal·lats a `I:\TerraLab`. Una tria manual es conserva mentre el servidor és obert, incloses les recàrregues del navegador. Reiniciar el servidor restableix l'automatisme. Si la font triada deixa de ser vàlida, s'activa la disponible i s'informa del canvi.

![Combo amb Baixar dins les files](selector-catalegs-combinat.png)

La captura anterior conserva la fita inicial del selector. La [correcció posterior de gestió i profunditat](biblioteca-profunditat/README.md) manté **Baixar actiu també amb dades instal·lades** i obre la fitxa del gestor per configurar V o G; no selecciona aquella fila. Les opcions sense dades vàlides no es poden activar. El teclat permet navegar entre files i accions, seleccionar i tancar el desplegable amb Esc. Esc dins del combo conserva el mode instrumental.

La repetició a `64e75fd`, amb servidor nou, ha superat les mateixes tres seleccions, recàrrega, teclat i les dues peticions de descàrrega interceptades: [resultat vigent](biblioteca-profunditat/selector-catalegs.json) i [captura vigent](biblioteca-profunditat/selector-catalegs-combinat.png).

## Recomptes amb la biblioteca local

| Concepte | Valor |
|---|---:|
| Registres SIMBAD fins a V ≤ 8 | 40.811 |
| Residents en SIMBAD sol | 40.416 |
| Gaia general, en Gaia sol | 62.723 |
| Correspondències exactes en Combinat | 14.477 |
| Correspondències astromètriques en Combinat | 25.029 |
| Suplements SIMBAD en Combinat | 367 |
| Ambigüitats excloses en Combinat | 543 |
| Components exclosos SIMBAD / Gaia en Combinat | 296 / 147 |
| SIMBAD exclosos per qualitat/transitoris | 99 |
| Residents en Combinat | 62.943 |

Combinat no concatena les llistes: 62.723 + 367 − 147 = 62.943. Conserva els identificadors de 64 bits, les bandes i els orígens. SIMBAD aporta Johnson V publicada; Gaia conserva G/BP−RP i identifica les estimacions visuals. No s'utilitza `min_gaia_mag` per decidir absències. Els 543 casos ambigus no s'afegeixen com a fonts independents. Els recomptes no certifiquen completesa de SIMBAD.

La mostra de canvi de mode al navegador mesura 2.629 ms per SIMBAD, 1.970 ms per Gaia i 2.634 ms per Combinat entre clic i estat backend. Són tres canvis individuals, amb reconstrucció resident en segon pla; no són percentils ni un benchmark sostingut de render. [Estats i mesures reals](selector-catalegs.json).

## Integració instrumental

La [regressió instrumental](selector-instrumental.json) parteix de càmera amb 200 mm, 30 s, ISO 1600 i f/2,8. Al camp consultat hi ha 31.348 fonts profundes Gaia. Triar SIMBAD retira el recurs GPU, posa zero residents profunds i retorna `unavailable` amb el missatge de cobertura local V ≤ 8. Tornar a Combinat, mantenint la càmera, torna a carregar 31.348 fonts amb una revisió nova. No hi ha errors JavaScript. És una prova funcional amb el camp de la sessió, no una nova homologació astronòmica ni una comparació de rendiment entre camps fixats.

El canvi de catàleg invalida recursos i picking profunds i renova la consulta instrumental. També es prova al backend la invalidació del picking general anterior. La cerca i les dades generals es reconstrueixen a partir de la font seleccionada; no s'interroguen serveis remots durant el render.

## Proves executades

Des del worktree, amb `PYTHONPATH=backend/src`:

```powershell
python -m pytest -q backend/tests/test_star_catalog_selection.py backend/tests/test_simbad_step51.py backend/tests/test_simbad_batches.py backend/tests/test_observation_step19.py backend/tests/test_galactic_step10.py backend/tests/test_galactic_asset_variant.py
```

45 superades en la primera verificació integrada. Després del control addicional de canvis ràpids, s'han repetit només `test_star_catalog_selection.py`, `test_observation_step19.py` i `test_simbad_step51.py`: 25 superades. Inclouen tria automàtica, modes individuals, reconciliació, baixada/refresc que preserva la tria manual, resync, retorn al mode vigent mentre hi ha un altre canvi pendent, selecció no disponible i retirada d'una font.

```powershell
node frontend/src/tests/star_catalog_selector.browser.mjs http://127.0.0.1:14398 docs/evidencies/pas5.1
node frontend/src/tests/star_catalog_instrumental.browser.mjs http://127.0.0.1:14398 docs/evidencies/pas5.1
```

Totes dues superades amb l'entrypoint oficial i Chrome headless, 1280 × 850. La primera verifica Combinat inicial, les tres tries, recàrrega, teclat i dos Baixar dins del combo. Per comprovar Baixar amb recursos absents sense tocar els fitxers reals, injecta només l'estat UI d'indisponibilitat i intercepta la petició abans d'enviar-la. Confirma `sky.stars.simbad::johnson-v65` i `sky.stars.full::dr3`, sense canvi de mode. Aquesta fixture no demostra una descàrrega íntegra: la descàrrega real SIMBAD ja es va verificar a la [fita dels lots](lots-simbad.md).

Des de `frontend/`, s'ha compilat només `src/tests/observation_step19.test.ts` amb esbuild i s'ha executat `node .test-dist/observation_step19.test.js`: superada. El bundler de l'entrada oficial també compila. `npm run typecheck` continua fallant pels mateixos 11 errors previs a `atmosphere_renderer.test.ts` i `GroundLightsLayerRenderer.ts`; no hi ha errors als fitxers nous o modificats del selector.

`node --check` passa per `simbad_only.browser.mjs` i `stellar_integrity.browser.mjs`, adaptats perquè l'escenari exclusiu seleccioni SIMBAD explícitament. No s'han repetit els seus recorreguts complets. `git diff --check` passa. `python tools/validate_docs.py` manté les 13 incidències prèvies de 7.1/7.2; `python tools/check_doc_links.py` manté els sis enllaços trencats previs d'aquests passos. Cap incidència correspon a documents modificats en aquesta fita.

## Incidències durant la fita

- Una prova antiga exigia no construir mai l'adaptador Gaia. Ha fallat amb el nou requisit; s'ha actualitzat per seleccionar SIMBAD explícitament i verificar el retorn a Gaia si SIMBAD deixa de ser vàlid.
- El primer typecheck va detectar dos problemes nous de tipatge —listener amb contracte incomplet i accés a `resourceId` sense restringir el tipus de selecció—, corregits abans de la verificació final.
- La primera regressió instrumental va esgotar 90 s perquè Esc del combo arribava abans al gestor global i tornava a ull nu. El gestor global ara escolta en propagació i el combo consumeix Esc. El control es va reforçar per esperar una revisió profunda nova: l'estat anterior `ready` no era evidència vàlida. Això va revelar la invalidació incorrecta del temporitzador per snapshots d'estat; ara es comproven revisió instrumental i clau científica, en lloc de la identitat de l'objecte JavaScript.

## Límits i treball pendent

El Pas 5.1 continua parcial: homologació fotomètrica/DPR/crepuscle, estabilitat sostinguda de memòria, dades reals SIMBAD més profundes que V=8, grans volums i combinació profunda SIMBAD–Gaia. Gaia i Combinat usen la profunditat Gaia local; SIMBAD sol usa l'índex SIMBAD local. No s'han repetit les bateries exhaustives ja documentades amb codi no afectat.

No canvien empaquetament ni llicències. Els catàlegs es mantenen a la biblioteca local; els drets de redistribució dels camps i l'autorització comercial Gaia continuen pendents. Les atribucions són al [README principal](../../../README.md). La [visió adaptativa](../../tasques/idees-per-madurar/visio-adaptativa-estrelles.md) és una proposta amb interruptor al Camp estel·lar i indicador al HUD, encara sense implementació.
