# Validació dels passos 32–36

> Evidència de la primera versió per parelles. Per al comportament vigent de descoberta i catàleg mundial, consulta la [prova d'Explora el cel](../pas33/validacio-cercador.md).

## Entorn i reproducció

S'han baixat directament els quatre fitxers NAIF del manifest de l'aplicació i se n'han comprovat els SHA-256: `naif0012.tls`, `pck00011.tpc`, `de440s.bsp` i `mar099s.bsp`. El manifest de prova té només aquests quatre fitxers instal·lats. L'adaptador fa servir `IAU_EARTH` en absència del PCK binari terrestre; la prova no homologa ITRF93, LOLA, Io ni el DEM real.

- Backend (14 proves aprovades): `python -m pytest -q backend/tests/test_ephemeris_events.py` amb `TERRALAB_DATA_ROOT` apuntant als recursos de prova.
- Regressió: `python -m pytest -q backend/tests/test_astronomical_events_step9.py`, amb **els mateixos recursos** a la base `a8c7eee` i a la revisió. Ambdues donen **11 proves aprovades i 5 fallades**: tres de toleràncies topocèntriques de Torroja, una de LOLA absent i una d'Io sense SPK instal·lat. No és una homologació del pas 9 amb tots els recursos.
- Frontend: `npm test` i `npm run build` a `frontend/`. `npm run typecheck` conserva els 11 diagnòstics de la base (prova d'atmosfera i un import de llums terrestres).
- Navegador: `TERRALAB_BROWSER_URL=http://127.0.0.1:14398 npm run test:ephemeris-browser` amb el backend anterior i Chromium. Permet indicar `CHROME_EXECUTABLE` i un directori existent a `EPHEMERIS_SCREENSHOT_DIR`. Verifica navegació de pestanyes amb teclat, consulta, render estàtic i animat, un únic salt temporal, contactes i fitxa lunar.
- El backend també prova revisions i separació de dos clients, filtre d'horitzó artificial, paginació, reutilització de la memòria cau i absència de falses arrels a 180°.

## Fites contrastades

| Cas | Resultat de la prova | Referència o tolerància |
|---|---|---|
| Quatre fases de gener de 2025 | 6 23:56, 13 22:27, 21 20:31, 29 12:36 (UTC, arrodonit al minut) | [USNO, fases principals](https://aa.usno.navy.mil/data/MoonPhases?year=2025), tolerància de 2 minuts |
| Oposició de Mart | 16 de gener de 2025 | [NASA, Mart en retrogradació](https://science.nasa.gov/image-article/apod-2025-may-30-mars-in-the-loop/), dia UTC |
| Màximes elongacions | Venus 10 de gener de 2025 i Mercuri 8 de març de 2025 | Regressió DE440s amb tolerància d'un dia de calendari; pendent oracle extern minut a minut |
| Perigeu i apogeu de gener de 2025 | ~370.207 km i ~404.258 km | Extrems i ordre de magnitud DE440s; pendent contrast extern |
| Sol/Lluna i eclipsi del 8 d'abril de 2024 | Dallas: total, 18:42 UTC i quatre contactes; el mínim de parella també a 18:42 UTC | [NASA, eclipsi total del 8 d'abril de 2024](https://eclipse.gsfc.nasa.gov/OH/OH2024.html); el màxim global de la NASA no és el màxim topocèntric a Dallas |
| Eclipsi lunar del 14 de març de 2025 | Total; màxim 06:59 UTC; visible a Dallas i no visible des de Delhi | [NASA, eclipsis lunars](https://eclipse.gsfc.nasa.gov/lunar.html), contrast del màxim fins a 2 minuts. La prova passa també un horitzó sintètic de 89° per bloquejar l'eclipsi solar. |

Totes les hores de resultats es codifiquen en UTC. El refinament numèric d'un segon **no** garanteix exactitud física d'un segon ni exhaustivitat: la detecció depèn del mostreig, els nuclis i l'horitzó. No hi ha catàleg mundial solar, validació del DEM real, vídeo ni prova de rendiment general.
