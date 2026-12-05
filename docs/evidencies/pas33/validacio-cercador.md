# Validació de la finestra «Explora el cel»

A `best_today`, amb Chromium, l'aplicació en marxa, OpenNGC real i un conjunt de prova de [nuclis SPICE verificats](../pas32/validacio-efemerides.md):

- **Nit**: cinc targetes SVG al resum, sense filtre visible. Clicar una targeta mou la càmera. **Més…** obre el rànquing sencer, i cercar `ng` troba identificadors NGC mentre que `iNg Nebula` troba **M57 · Ring Nebula (NGC 6720)**. El filtre nord-oest modifica els resultats. [Captura del cercador de la nit](../pas31/cerca-ring-nebula.webp).
- Els tres resums comparteixen el mateix patró plegable. Els controls de cerca continuen dins la finestra, no als resums.
- **Efemèrides**: cinc fites ordenades des de la data simulada, sense enviar cap parella des del client. **Més…** obre la segona pestanya del mateix diàleg i mostra la primera pàgina, amb la resta navegable. Clicar la primera targeta envia un únic salt temporal i selecciona el cos mòbil amb les posicions del nou instant. [Captura](efemerides-automatiques.webp).
- **Eclipsis (prova històrica, anterior al filtre local del pas 35)**: cinc primeres prediccions mundials. La cerca avançada retorna el total del 8 d'abril de 2024 amb el filtre solar/total, encara que el lloc no en vegi totes les fases. Clicar la targeta solar pel títol o activar una targeta lunar amb Retorn envia un únic canvi de temps i centra el Sol o la Lluna, respectivament. [Captura](../pas35/eclipsi-mundial.webp).
- Les fletxes mouen el focus entre pestanyes i **Esc** tanca el diàleg des del camp de cerca retornant el focus al botó d'origen. **Properes fites** de la Lluna continua operativa.

## Visibilitat local (regressió)

En la descoberta i la consulta per parelles es comprova el limbe dels cossos mòbils i el punt fix d'OpenNGC a l'instant refinat. Calen els dos actors visibles per entrar al resultat, abans de deduplicar, comptar o paginar. L'horitzó usa la lectura del pas 22, amb alternativa astronòmica explícita per a les direccions sense DEM. La memòria cau només conserva la geometria i els contactes horitzontals; els canvis de perfil reavaluen els contactes i no tornen a calcular els candidats amb SPICE. No es mou el mínim a l'hora de sortida o posta.

Les proves inclouen una carena sintètica que tapa només un dels participants (mòbil i punt OpenNGC en casos separats), un cos sota l'horitzó astronòmic, paginació, i el descart d'un resultat quan el perfil canvia durant la consulta. La ruta del navegador sense DEM comprova l'etiqueta de l'horitzó astronòmic al resum i la finestra, i que el salt a una targeta atura el rellotge al nou instant per centrar-hi l'astre. El catàleg mundial d'eclipsis manté el seu abast independent.

## Reproducció

- Regressió dels panells plegables i la navegació: prova Chromium del directori amb OpenNGC i els quatre nuclis NAIF, 11 proves dirigides d'efemèrides i eclipsis, suite del frontend i compilació.
- Validació original: `pytest -q backend/tests/test_automatic_ephemerides.py backend/tests/test_eclipse_directory.py backend/tests/test_ephemeris_events.py backend/tests/test_tonight_recommendations_step31.py backend/tests/test_trajectory_visibility_step22.py backend/tests/test_fixed_sky_visibility_step31_1.py`: **46 proves aprovades**.
- Frontend: `npm test` i `npm run build` a `frontend/`. Amb el servidor en marxa, indica `TERRALAB_BROWSER_URL` i executa `npm run test:ephemeris-browser` o `node src/tests/tonight_step31.browser.mjs`; les proves admeten `CHROME_EXECUTABLE`.
- El catàleg OpenNGC de la prova és `da90466031b0372c896588b85be6016c617e205b`. La prova d'efemèrides verifica una aproximació Lluna–M4 i la repetició sense noves consultes SPICE. La prova d'eclipsis comprova 452 entrades i distingeix Dallas (total, quatre contactes) de Delhi (el mateix eclipsi figura al catàleg, però no hi és visible).
- Referències del catàleg: [NASA/GSFC solar](https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html) i [NASA/GSFC lunar](https://eclipse.gsfc.nasa.gov/LEcat5/LE2001-2100.html). Materials i atribució a [THIRD-PARTY](../../../THIRD-PARTY.md).

## Límits de la verificació

El rànquing nocturn usa mostres de fins a 90 s i finestres d'almenys 10 min; no substitueix la trajectòria fina del pas 22. Les alertes automàtiques són mínims mostrejats, no un cens exhaustiu d'ocultacions, i només usen centres de cossos coberts pels nuclis instal·lats. El catàleg d'eclipsis és mundial i abasta 2001–2100. El màxim mundial publicat és UT1 aproximat a UTC; no s'ha de confondre amb l'hora local de màxim. No s'ha homologat el DEM real ni s'han instal·lat tots els nuclis planetaris. No s'ha fet auditoria amb lector de pantalla.


## Precàrrega, seguiment conjunt i llum diürna

- El 21/12/2026 a les 12:29 UTC, la conjunció Mercuri–NGC 6369 queda exclosa al Priorat. Amb SPICE i OpenNGC, el Sol és a 24,88° i la separació de la parella és de 0,323°. El filtre usa l'altura del Sol a l'instant refinat, no només el relleu.
- `ephemeris_preload.browser.mjs`: Chromium amb missatges simulats comprova precàrrega abans d'obrir el panell, reutilització, canvis de lloc i cerca en canviar filtres sense botó.
- `group_ephemeris.browser.mjs`: Chromium amb servidor i SPICE reals i la targeta Lluna–Plèiades injectada. Comprova les dues etiquetes, el punt mitjà abans i després d'avançar una hora, i el retorn a la selecció individual.
- `lunar_stellar_occlusion.browser.mjs`: Chromium amb WebGL comprova que el disc lunar tapa el senyal d'una estrella del darrere i que el senyal d'una estrella veïna no canvia, a ull nu, en mode telescopi i en mode fotogràfic.
