# Continuïtat de la fase durant l'arrossegament de l'hora

- **Cas:** Priorat (41,212403° N, 0,807272° E), 21 de desembre de 2026. Canvi de les 18:00 a les 21:00 UTC amb la línia de temps.
- **Verificació:** Chromium amb el servidor real i els nuclis NAIF DE440s, LSK i PCK. Es mesura el vector que rep el material del renderer, no només el percentatge que envia el servidor.
- **Lluna:** 92,81226 % de disc il·luminat en previsualitzar i 92,81233 % en aplicar l'instant definitiu.
- **Venus:** 42,82958 % en previsualitzar i 42,83363 % en aplicar l'instant definitiu. S'inspecciona la fase del material encara que l'astre quedi sota l'horitzó en aquest cas.
- **Orientació:** la previsualització conserva el quaternió de la textura lunar de l'últim estat definitiu; només substitueix el vector d'il·luminació. No hi ha cap petició nova ni canvi de protocol.
- **Reproducció:** amb el servidor arrencat amb SPICE, `TERRALAB_BROWSER_URL=http://127.0.0.1:14398 node frontend/src/tests/timeline_phase.browser.mjs`. Aquest cas verifica la continuïtat en un punt del temps, no una homologació completa dels models de fase.
