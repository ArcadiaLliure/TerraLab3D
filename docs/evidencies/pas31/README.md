# Pas 31 · Primera iteració d'«El millor d'aquesta nit»

Base `best_today` `5025f11`. Entorn Linux, Chromium headless, OpenNGC oficial fixat al registre de recursos. Cas reproduït: 41,15° N, 1,10° E, 3 de desembre de 2026 a les 22:00 UTC, horitzó astronòmic de reserva perquè l'entorn no té DEM instal·lat.

![Panell de recomanacions amb miniatures SVG locals](panell-recomanacions.webp)

## Reproducció

1. Instal·lar [OpenNGC](../pas31.1/README.md) i arrencar `python tools/run_terralab3d.py`.
2. Obrir `Cel → El millor d'aquesta nit`. Comprovar cinc recomanacions, amb SVG local i etiqueta de tipus, franja UTC, millor hora i altura.
3. Canviar a Nord-oest. La llista canvia i es torna a calcular des del mateix lloc i data simulats. «Centra-hi la vista» fa moure la càmera a l'objecte.
4. Amb Chromium disponible, executar:

```bash
TERRALAB_TONIGHT_TEST_URL=http://127.0.0.1:14398 node frontend/src/tests/tonight_step31.browser.mjs
python -m pytest -q backend/tests/test_tonight_recommendations_step31.py backend/tests/test_fixed_sky_visibility_step31_1.py backend/tests/test_trajectory_visibility_step22.py
npm --prefix frontend run build
npm --prefix frontend test
```

**Resultats:** [prova d'integració Chromium](recomanacions-chromium.json) superada sense errors de pàgina; 20 proves dirigides Python superades; compilació i proves frontend superades. El typecheck general encara retorna les 11 incidències de la base a `atmosphere_renderer.test.ts` i `GroundLightsLayerRenderer.ts`, sense diagnòstics als fitxers canviats.

## Límits

Primera llista de cel profund d'OpenNGC. L'horari de foscor és una aproximació del model solar existent a −18°. No hi ha encara gràfic d'altura, filtres combinats, planificador, persistència ni homologació amb DEM real. La comprovació de moviment de la càmera no modifica l'hora simulada.
