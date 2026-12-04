# Validació del directori local d'eclipsis

- **Tarragona, 12/08/2026:** total amb els quatre contactes. Amb el conjunt mínim SPICE, C2 = 18:29:28 UTC i C3 = 18:30:35 UTC (arrodonits al segon). [ServiAstro (UB)](https://serviastro.ub.edu/fenomens/eclipsi-de-sol/eclipsi-total-de-sol-12-dagost-de-2026) publica 20:29:25 i 20:30:25 CEST. A Barcelona, el mateix eclipsi és parcial.
- **Carena sintètica a Tarragona:** amb 5° d'alçada entre els azimuts 280° i 300°, la totalitat queda tapada. La llista recomana la fase parcial i navega dins del tram visible. Una direcció sense dades no es substitueix per un horitzó pla si el relleu és actiu.
- **Priorat:** el 18/07/2027 l'eclipsi lunar queda sota l'horitzó; només consta al catàleg mundial. El 02/08/2027 és total a escala mundial però parcial localment.
- **Interfície:** [Tarragona amb contactes](eclipsi-local-tarragona.webp) i [predicció lunar no visible al catàleg mundial](cataleg-mundial-eclipsi-no-visible.webp). El salt de la targeta solar s'ha comprovat amb el servidor real des de Chromium.
- **Reproducció:** `PYTHONPATH=backend/src pytest backend/tests/test_eclipse_directory.py` amb els recursos SPICE gestionats. Amb el servidor arrencat, executa `TERRALAB_BROWSER_URL=http://127.0.0.1:14398 node frontend/src/tests/local_eclipses.browser.mjs`.
- **Limitacions:** no s'ha utilitzat el DEM real de la captura. La regressió s'ha executat amb DE440s, LSK i PCK de text. Les sis proves del pas 9 que fallen amb aquest conjunt limitat també fallen a la base sense la correcció.
