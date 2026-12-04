# Validació de la finestra «Explora el cel»

A `best_today`, amb Chromium, l'aplicació en marxa, OpenNGC real i un conjunt de prova de [nuclis SPICE verificats](../pas32/validacio-efemerides.md):

- **Nit**: cinc targetes SVG al resum, sense filtre visible. Clicar una targeta mou la càmera. **Més…** obre el rànquing sencer, i cercar `ng` troba identificadors NGC mentre que `iNg Nebula` troba **M57 · Ring Nebula (NGC 6720)**. El filtre nord-oest modifica els resultats. [Captura del cercador de la nit](../pas31/cerca-ring-nebula.webp).
- **Efemèrides**: cinc fites ordenades des de la data simulada, sense enviar cap parella des del client. **Més…** obre la segona pestanya del mateix diàleg i mostra la primera pàgina, amb la resta navegable. [Captura](efemerides-automatiques.webp).
- **Eclipsis**: cinc primeres prediccions mundials. La cerca avançada retorna el total del 8 d'abril de 2024 amb el filtre solar/total, encara que el lloc no en vegi totes les fases. **Anar a la data** envia un únic canvi de temps. [Captura](../pas35/eclipsi-mundial.webp).
- Les fletxes mouen el focus entre pestanyes i **Esc** tanca el diàleg des del camp de cerca retornant el focus al botó d'origen. **Properes fites** de la Lluna continua operativa.

## Reproducció

- Backend: `pytest -q backend/tests/test_automatic_ephemerides.py backend/tests/test_eclipse_directory.py backend/tests/test_ephemeris_events.py backend/tests/test_tonight_recommendations_step31.py backend/tests/test_trajectory_visibility_step22.py backend/tests/test_fixed_sky_visibility_step31_1.py`: **46 proves aprovades**.
- Frontend: `npm test` i `npm run build` a `frontend/`. Amb el servidor en marxa, indica `TERRALAB_BROWSER_URL` i executa `npm run test:ephemeris-browser` o `node src/tests/tonight_step31.browser.mjs`; les proves admeten `CHROME_EXECUTABLE`.
- El catàleg OpenNGC de la prova és `da90466031b0372c896588b85be6016c617e205b`. La prova d'efemèrides verifica una aproximació Lluna–M4 i la repetició sense noves consultes SPICE. La prova d'eclipsis comprova 452 entrades i distingeix Dallas (total, quatre contactes) de Delhi (el mateix eclipsi figura al catàleg, però no hi és visible).
- Referències del catàleg: [NASA/GSFC solar](https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html) i [NASA/GSFC lunar](https://eclipse.gsfc.nasa.gov/LEcat5/LE2001-2100.html). Materials i atribució a [THIRD-PARTY](../../../THIRD-PARTY.md).

## Límits de la verificació

El rànquing nocturn usa mostres de fins a 90 s i finestres d'almenys 10 min; no substitueix la trajectòria fina del pas 22. Les alertes automàtiques són mínims mostrejats, no un cens exhaustiu d'ocultacions, i només usen centres de cossos coberts pels nuclis instal·lats. El catàleg d'eclipsis és mundial i abasta 2001–2100. El màxim mundial publicat és UT1 aproximat a UTC; no s'ha de confondre amb l'hora local de màxim. No s'ha homologat el DEM real ni s'han instal·lat tots els nuclis planetaris. No s'ha fet auditoria amb lector de pantalla.
