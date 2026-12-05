# Validació dels trànsits solars i les ocultacions lunars

[Pas 36.2](../../tasques/completat/pas36.2-transits-solars-ocultacions.md) · Proves sobre `best_today` amb recursos SPICE gestionats (DE440s, LSK/PCK i kernels de Mart i Saturn), OpenNGC i una carena sintètica per al relleu.

## Contactes de contrast

| Fenomen | Observació | Contactes d'extrem calculats (UTC) | Referència |
|---|---|---|---|
| Trànsit de Mercuri, 11/11/2019 | Dallas; entrada sota l'horitzó | 12:36:12 / 18:04:26 | [Catàleg NASA/GSFC](https://eclipse.gsfc.nasa.gov/transit/catalog/MercuryCatalog.html), contactes geocèntrics 12:35 / 18:04 |
| Trànsit de Venus, 05–06/06/2012 | Honolulu | 22:10:19 / 04:44:26 | [Catàleg NASA/GSFC](https://eclipse.gsfc.nasa.gov/transit/catalog/VenusCatalog.html), contactes geocèntrics 22:09 / 04:49 |
| Ocultació lunar de Saturn, 21/08/2024 | Greenwich | 03:28:18 / 04:21:28 | [British Astronomical Association](https://britastro.org/2024/observers-challenge-a-lunar-occultation-of-saturn-on-2024-august-21): desaparició i reaparició 03:28:42 / 04:21:12; es comparen amb els punts mitjans de cada parell de contactes |

En la comparació solar s'admeten 180 s per a Mercuri i 480 s per a Venus pel contrast de referències geocèntriques arrodonides amb contactes topocèntrics. No són toleràncies d'homologació local. A Greenwich s'admeten 120 s amb el limbe lunar circular; no es modelen els anells. A Sydney la mateixa ocultació no surt. La finestra de vint anys retorna Mercuri el 13/11/2032 des del Camp de Tarragona.

## Reproducció

En una execució de la bateria, la cerca SPICE de vint anys va trigar 1,89 s i la del dia de l’ocultació a Greenwich, 0,62 s. Són temps de les proves de backend, no mesures de la interfície ni garanties de rendiment.

- Backend: `python -m pytest -q backend/tests/test_disc_events.py backend/tests/test_automatic_ephemerides.py backend/tests/test_ephemeris_events.py backend/tests/test_eclipse_directory.py`, amb `PYTHONPATH=backend/src` i els recursos indicats.
- Frontend: `npm run build` i `npm test` a `frontend/`. La comprovació de tipus global encara falla per errors previs als fitxers d'atmosfera i llums de terra.
- Chromium: `TERRALAB_BROWSER_URL=<URL local> node src/tests/disc_events.browser.mjs` des de `frontend/`, amb els kernels necessaris. Comprova els dos tipus, els contactes i el salt al Sol i la Lluna. També s'han exercitat la pàgina i la navegació del nou filtre amb el servidor real.
- Relleu: proves de carena parcial i total, absència de dades DEM, jornada diürna i nocturna, i ocultació d'una estrella de prova. Resten pendents el contrast amb DEM real i l'homologació amb un catàleg estel·lar instal·lat.

![Trànsits solars amb Mercuri i el detall dels contactes](transit-mercuri.webp)

![Contactes de l'ocultació de Saturn vista des de Greenwich](ocultacio-saturn.webp)


## Regressió 51 Piscium

- Observador de la incidència: 41,212403° N, 0,807272° E; altura adoptada 378,5 m. Estrella: [51 Piscium (SIMBAD)](https://simbad.idia.ac.za/simbad/sim-id?Ident=%401414239&Name=%2A++51+Psc&submit=submit).
- El 18/12/2026 a les 09:26:07 UTC, SPICE dona −29,07° d'altura al centre lunar. A `328f896`, la consulta produïa la targeta de «visible» encara que tots dos contactes fossin marcats com a no visibles. L'estrella usava els eixos nord i amunt intercanviats respecte de la Lluna.
- Amb els eixos unificats, el resultat no apareix ni en «Tots» ni en «Ocultacions lunars». Una prova, amb els mateixos recursos SPICE, comprova també que projectar la direcció de la Lluna amb la matriu dona el vector local del mateix adaptador.
- Proves addicionals amb relleu sintètic: perfil absent o sector sense DEM no es tracten com a verificats si la vista mostra relleu, però un perfil pla cobreix correctament la direcció. Es continuen mostrant els trànsits i les ocultacions que tenen contactes o trams visibles. La comprovació de la carena exacta amb el DEM de la captura continua pendent.


## Regressió de la línia de temps

A la mostra del 21/12/2026 a les 21:12:34 UTC, amb SPK reduïts, el càlcul ràpid anterior fallava amb `SPKINSUFFDATA` si no podia calcular tots els cossos. La volta d'estrelles rebia el marc sideral per separat, mentre la posició dels planetes i de la Lluna podia quedar congelada.

- Ara es conserva el Sol, la Lluna i els cossos disponibles encara que en falti algun d'opcional. El marc d'estrelles i les posicions dels cossos s'apliquen en el mateix estat temporal; el seguiment usa la posició visual interpolada. Les consultes dels resums no competeixen mentre s'arrossega.
- Verificat amb Chromium i el servidor real: cerca una ocultació de Saturn, centra la Lluna i arrossega la línia. Es comproven diversos instants de previsualització amb canvi del marc sideral i de les direccions de la Lluna i Mercuri, cap nova consulta d'efemèrides durant el gest i el retorn a l'estat definitiu a les 23:59:59 UTC del mateix dia.
- Verificació: 45 proves dirigides de backend amb SPICE i OpenNGC, compilació i bateria del frontend. La comprovació de tipus només retorna diagnòstics que ja existien a la branca.

### Rebot després de centrar la Lluna

En el diagnòstic del 21/12/2026, a 41,212403° N, 0,807272° E i 378,5 m, entre les 04:00 i les 20:00 UTC l'angle horari lunar avança uns 229°. La interpolació anterior dels vectors locals podia recular uns 131° pel camí curt tot i rebre mostres ordenades. La prova analítica usa posicions topocèntriques SPICE i reprodueix la interpolació anterior; no és una mesura de la captura de l'usuari.

- Els salts llargs, els canvis de sentit i les ràfegues s'apliquen sense transició. Els trams curts de fins a cinc minuts simulats comparteixen una transició visual de 40 ms entre els cossos i el marc estel·lar.
- La prova unitària comprova que el gest talla l'enquadrament antic sense desactivar el seguiment; també comprova que l'estat definitiu pot acabar la transició del marc estel·lar quan coincideix la generació.
- A Chromium, després de seleccionar l'ocultació de Saturn, la prova comprova el vector que consumeix el renderitzador i la matriu estel·lar després dels salts a les 04:00, les 20:00 i les 08:00, i l'alineació de la càmera amb la Lluna en seguiment. S'avalua també el lliurament de l'estat definitiu al marge dret i la represa del rellotge.

## Regressió 44 Cap i filtre de llum

- [44 Cap (SIMBAD, HIP 107232)](https://simbad.idia.ac.za/simbad/sim-id?Ident=HIP+107232): V = 5,879. Al punt de prova del Priorat (41,212403° N, 0,807272° E; 378,5 m), el Sol és a +6,75° a l'hora de la captura (15:39:25 UTC) i a −5,20° a la reaparició (16:55:08 UTC), encara al crepuscle civil. Sense el DEM de l'usuari, SPICE prediu els contactes geomètrics però cap tram supera el filtre de contrast solar per defecte. El mode geomètric recupera l'entrada a les 15:38:25 UTC i la marca com a diürna.
- Verificat a Chromium amb els nuclis bàsics i un registre local del 44 Cap: sense resultat per defecte, resultat en activar el mode geomètric, i trànsit solar diürn disponible. Per reproduir el recorregut reduït: `TERRALAB_BROWSER_URL=http://127.0.0.1:14398 TERRALAB_TEST_DAYTIME_STAR=1 TERRALAB_TEST_TWILIGHT_ONLY=1 node frontend/src/tests/disc_events.browser.mjs`.
- En la prova amb una posta sintètica, el tram per defecte queda retallat al moment en què el Sol baixa de 0°. Si una carena tapa tot el tram posterior, no es recomana l’ocultació. Una ocultació íntegrament diürna no ocupa cap plaça del resum; els controls dels trànsits diürns de Venus i Mercuri continuen vigents.
