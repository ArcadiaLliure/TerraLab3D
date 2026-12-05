# Cerca del cúmul M45 i de les seves efemèrides

La font és l'[annex oficial d'OpenNGC](https://github.com/mattiaverga/OpenNGC/blob/da90466031b0372c896588b85be6016c617e205b/database_files/addendum.csv), SHA-256 `1d8f0914e643ada325a5a94d88d8fefad6a4937a2f77cc34f21483af22b11983`. Només s'afegeix al CSV gestionat de la mateixa revisió, no als catàlegs personalitzats. Es reconstrueix en obrir l'índex visual antic, sense tornar a descarregar el catàleg instal·lat. El catàleg espacial passa de 13.309 a 13.372 registres consultables. `Mel022` és el cúmul obert M45; `NGC1432` continua sent la nebulosa de Maia.

![Cerca de les Plèiades sobre dos anys, amb cinc conjuncions](cerca-pleiades.webp)

## Reproducció

- [Prova de navegador](../../../frontend/src/tests/pleiades_ephemeris.browser.mjs) amb el servidor real, Chromium i el CSV gestionat. Al filtre «Objecte o cos», `M45` i `Plèiades` retornen el cúmul, i `NGC 1432` retorna Maia. En clicar una conjunció amb la Lluna, el navegador mostra les dues etiquetes en seguiment.
- [Regressions de l'adaptador](../../../backend/tests/test_ngc_adapter.py) per a la reconstrucció d'un índex antic, el canvi de versió i els àlies a «Cerca objecte». [Regressió del motor](../../../backend/tests/test_automatic_ephemerides.py) per a la paritat entre els blocs de la cerca filtrada i la general.
- Amb DE440s, LSK, PCK i mar099s, lloc 41,212403° N, 0,807272° E, 377,6 m i l'interval 20-11-2026 a 18-11-2028 (inclosos, UTC), el servei va retornar cinc aproximacions de M45. La primera és el 21 de desembre de 2026 a les 23:50:06 UTC, a 0,760° del centre del cúmul. Per NGC 1432, la primera és a les 23:04:07 UTC, a 0,425°.
- En la prova directa del motor amb quatre nuclis, cercar M45 en fred va trigar 3,42 s i repetir amb «Plèiades» 0,006 s, reutilitzant els blocs. Cercar `NGC1432` en fred va trigar 3,27 s. Aquestes mesures són locals, no un límit de resposta garantit.
- La prova de navegador i la mesura de dalt usen l'horitzó astronòmic, sense DEM. No homologuen què es veu des d'una carena concreta ni una ocultació de cap estrella del cúmul.
