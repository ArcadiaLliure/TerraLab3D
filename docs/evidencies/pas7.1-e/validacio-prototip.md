# Validació del prototip de claror lunar a ull nu

**Base:** pas 7.1-E a `main` (`74f616f`); canvis en `moon_glow`. Model V aproximat, cel serè. No és una lectura SQM.

- `PYTHONPATH=backend/src pytest -q backend/tests/test_lunar_sky_brightness.py backend/tests/test_bortle_photometry.py backend/tests/test_lighting_step8_7.py backend/tests/test_ephemeris_step8.py`: 36 proves correctes. Avís existent per dades IERS caducades del paquet skyfield-data. Els casos numèrics a `k=0,20` reprodueixen la comparació del pla; el prototip visual fa servir `k=0,25`, el valor per defecte del compositor.
- `npm --prefix frontend test`: bateria i prova nova de taula persistent, marc ENU, degradació de contrast, selecció i alliberament de textura. `npm --prefix frontend run build`: compilació correcta.
- El canvi de contrast és orientatiu. El fons de referència fix de 21,50 mag/arcsec² V no es confon amb el Bortle/SQM configurat ni amb el buffer artificial. La resposta visual es va atenuant en crepuscle; no és un càlcul fotomètric diürn.

## Execució al navegador

`TERRALAB_LUNAR_TEST_URL=<url local> CHROME_BIN=<Chromium> node frontend/src/tests/lunar_sky.browser.mjs`, amb SPICE DE440s i Chromium WebGL per programari. Observador per defecte al Priorat (41,2124° N, 0,8073° E), sense biblioteca DEM local, 24-12-2026 00:00 UTC, FOV 50°. Altura lunar 75,84° i solar −72,19°. Mitjana del canal verd a la mateixa regió de pantalla (0–255): 21,14 sense claror, 58,33 amb claror i 21,14 novament en desactivar-la. Són valors de píxel del prototip, no luminàncies del lloc. També s'ha confirmat que el paquet de previsualització a les 01:00 UTC fa servir la mateixa direcció lunar per al camp i per a l'astre. No es verifica aquí la fluïdesa entre fotogrames.

![Retall de cel a ull nu amb el canal lunar desactivat](ull-nu-sense-claror-lunar.webp)
![Mateix retall amb el canal lunar activat](ull-nu-amb-claror-lunar.webp)

El comprovador estàtic complet de TypeScript manté 11 errors preexistents en el test antic d'atmosfera i el renderitzador de llums terrestres; no n'afegeix cap aquest canvi.

**Pendent:** calibratge visual, homologació amb DEM real, comparació fotomètrica independent, rendiment amb GPU i catàlegs reals, càmera/telescopi fora d'abast.
