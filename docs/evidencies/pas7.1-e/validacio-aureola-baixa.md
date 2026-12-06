# Aurèola lunar baixa: reproducció i correcció

> Evidència històrica del model anterior. El perfil vigent i el seu procediment de prova es descriuen a la [validació cromàtica](validacio-dispersio-cromatica.md).

## Escena i diagnòstic

TerraLab3D en Chromium/SwiftShader, ull nu. Base [`32f14b8`](https://github.com/ArcadiaLliure/TerraLab3D/tree/32f14b8310e08f3a530e68703a9470892c48db95). Priorat (41,2124033° N, 0,80727217° E; alçada sobre l’el·lipsoide reproduïda amb desplaçament vertical, sense el DEM de la captura), 25/11/2026 a les 18:05:08 UTC, DE440s/LSK/PCK i orientació lunar DE421. Lluna: **8,934°**, azimut 61,933°, magnitud V −12,453; Sol −17,381°. En les tres imatges, la càmera apunta a azimut 62,8°, altura 13° i camp horitzontal 46,3°. Les captures provenen del renderitzador real, no d’una composició.

El disc nocturn ja era geomètricament opac. En desactivar només «Llum lunar del cel», el disc conserva la seva aportació directa i desapareix el vel gris de l’aurèola. El model anterior feia servir el mateix factor d’extinció empíric per al camp ample i el refinament de dispersió molt a prop de la Lluna.

## Canvi i referències

La dispersió de camp ample conserva Krisciunas–Schaefer. L’ajust només multiplica **la diferència** entre el perfil proper i el de camp ample per `10^(−0,4 k ΔX)`, amb `ΔX = max(0, X_KY(h) − X_KS(h) − ΔX_30°)`. La referència a 30° conserva el cas de la taula 2 de KS91; no és un tall sobtat. No canvien el perfil a partir de 10°, l’adaptació visual, la radiància reflectida del disc ni la il·luminació directa. El fons, la composició del disc i el contrast/picking estel·lar comparteixen la correcció. La transmissió cromàtica del disc continua independent del Bortle: no s’hi ha afegit cap color fix.

Fonts consultades: [Krisciunas–Schaefer (1991), eq. 18–19 i taula 2](https://articles.adsabs.harvard.edu/pdf/1991PASP..103.1033K#page=6) i [Winkler (2022), §2.2 i apèndix A](https://arxiv.org/html/2205.07773). El pas per una columna atmosfèrica gairebé comuna prop de l’eix motiva la correcció diferencial. Aquesta no implementa la integral de Winkler ni constitueix fotometria independent o calibratge local d’aerosols.

## Resultats

| Separació respecte al centre lunar | Baixa abans | Baixa després | Alta abans i després |
| --- | ---: | ---: | ---: |
| 0,6° (fora del limbe) | +53 | +38 | +58 |
| 2° | +56 | +45 | +50 |
| 5° | +26 | +23 | +23 |
| 15° | +13 | +13 | +11 |

Diferència de la mediana del canal verd sRGB de 8 bits entre claror activada i desactivada, per mostres de 9 × 9 píxels centrades a camp de 8°. No són unitats de radiància. Mateixa fase, geometria i exposició de referència per a cada comparació *abans/després*. El commutador amb/sense claror manté la resposta d’adaptació pròpia de l’aplicació. El contrast del disc respecte d’una mostra a 0,6° puja de **63 a 67**; sense claror és **81** en les dues versions. La Lluna alta de control (24/12/2026 00:00 UTC, 75,836°) no varia en les mostres.

![Lluna baixa amb claror lunar abans de l’ajust](aureola-baixa-abans.webp)

![Lluna baixa amb claror lunar després de l’ajust](aureola-baixa-despres.webp)

![Mateixa escena després de l’ajust amb la claror lunar desactivada](aureola-baixa-desactivada.webp)

[Prova de navegador](../../../frontend/src/tests/lunar_low_aureole.browser.mjs): `CHROME_BIN` i `TERRALAB_LUNAR_TEST_URL`; `TERRALAB_LUNAR_EVIDENCE_DIR` si cal desar imatges. Amb `TERRALAB_LUNAR_BASELINE_JSON` comprova també el contrast, la reducció local i la invariància del camp ample i de la Lluna alta contra la sortida JSON de la base. El backend cobreix 2°, 9°, 30° i 75°, incloent-hi el límit de 10° de separació.
