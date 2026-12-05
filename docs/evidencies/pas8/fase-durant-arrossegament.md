# Continuïtat de la fase durant l'arrossegament de l'hora

- **Cas:** Priorat (41,212403° N, 0,807272° E), 21 de desembre de 2026. Canvi de les 18:00 a les 21:00 UTC amb la línia de temps.
- **Verificació:** Chromium amb el servidor real i els nuclis NAIF DE440s, LSK i PCK. Es mesura el vector que rep el material del renderer, no només el percentatge que envia el servidor.
- **Lluna:** 92,81226 % de disc il·luminat en previsualitzar i 92,81233 % en aplicar l'instant definitiu.
- **Venus:** 42,82958 % en previsualitzar i 42,83363 % en aplicar l'instant definitiu. S'inspecciona la fase del material encara que l'astre quedi sota l'horitzó en aquest cas.
- **Orientació en aquesta prova històrica de fase:** la versió provada conservava el quaternió de l’últim estat definitiu i només substituïa el vector d’il·luminació. Vegeu més avall la correcció posterior del salt d’orientació.
- **Reproducció:** amb el servidor arrencat amb SPICE, `TERRALAB_BROWSER_URL=http://127.0.0.1:14398 node frontend/src/tests/timeline_phase.browser.mjs`. Aquest cas verifica la continuïtat en un punt del temps, no una homologació completa dels models de fase.


## Salt d’orientació en deixar anar la barra

El previsualitzador actualitzava la posició i la fase del disc mentre retenia el quaternió anterior respecte de l’horitzó. Ara transmet el quaternió lunar `MOON_ME_DE421` per al mateix instant i observador que la posició. L’orientació i el vector d’il·luminació continuen separats. Només s’afegeix el càlcul lunar al lot existent: no hi ha més peticions ni es calculen orientacions planetàries noves. Si no hi ha nuclis lunars es preserva la reserva anterior, sense inventar cap orientació.

**Chromium + SPICE** (DE440s, LSK, PCK i marcs lunars DE421, sense marc terrestre d’alta precisió): observador per defecte al Priorat, 22-12-2026. Arrossegament de 18:25:15 a 22:08:34 UTC i retrocés fins a 20:50:00 UTC. El quaternió del grup que orienta el disc diferia 54,10° en el primer moviment i 19,03° en el retrocés. Són angles de la rotació 3D del disc, no el gir projectat a la pantalla. En deixar anar la barra i reconciliar el mateix instant, la diferència mesurada fou **0,00°** (tolerància de la prova: 0,001°).

Reproducció: `TERRALAB_LUNAR_TEST_URL=http://127.0.0.1:14398 node frontend/src/tests/lunar_orientation_scrub.browser.mjs`, amb Chromium i els nuclis actius. La prova Python compara els quaternions de previsualització amb els autoritatius SPICE a dos instants. També s’han executat les proves del frontend i 19 proves Python de previsualització i il·luminació.
