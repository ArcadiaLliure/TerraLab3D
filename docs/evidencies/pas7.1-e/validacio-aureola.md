# Aurèola de la Lluna alta: perfil i regressió

> Evidència històrica del model anterior. El perfil vigent i el seu procediment de prova es descriuen a la [validació cromàtica](validacio-dispersio-cromatica.md).

**Base:** [`e5581c7`](https://github.com/ArcadiaLliure/TerraLab3D/tree/e5581c7afa0aca8e86b1c45e370f025bd540cdf0). El perfil exterior anterior s'estenia fins al disc. El nou perfil reaprofita l'equació 19 de [Krisciunas–Schaefer (1991)](https://articles.adsabs.harvard.edu/pdf/1991PASP..103.1033K#page=6), regularitzada a 2° i unida al perfil de camp ample entre 6° i 10°. L'equació a partir de 10° no canvia. L'adaptació visual es calcula amb el perfil ample, fins i tot si la Lluna passa pel zenit. El coeficient i la forma de l'aurèola no són una mesura d'aerosols locals. La Taula 2 del mateix model serveix de control a 5° (fase 30°, Lluna a 30°, extinció 0,172), no d'homologació independent.

## Comparació a ull nu, amb la mateixa geometria

TerraLab3D a Chromium/SwiftShader amb nuclis DE440s/LSK/PCK, Priorat (41,2124° N, 0,8073° E), 24-12-2026 00:00 UTC. Lluna a 75,84°, Sol a −72,19°. Per a cada separació angular es conserva la mateixa altura de la línia de visió. Camp horitzontal de 8°; retall central idèntic de 320 × 160 píxels. El retall no necessita incloure el disc: se situa al costat, a dos graus del centre lunar.

![Fons a 2° amb el perfil ample anterior](aureola-2-graus-abans.webp)

![Fons a 2° amb l'aurèola local](aureola-2-graus-despres.webp)

| Separació al centre del retall | Abans | Amb aurèola local |
|---|---:|---:|
| 2° | 37,62 | 59,66 |
| 5° | 35,75 | 40,35 |
| 15° | 32,05 | 32,05 |
| 25° | 29,88 | 29,88 |
| 25°, control apagat | 21,07 | 21,07 |

Els valors són mitjanes del canal verd sRGB de 8 bits, no fotometria. A l'escena baixa del 21 de novembre (Lluna a 8,73°), el retall prop de la Lluna passa de 28,99 a 30,11; els retalls a 45° i 90° no canvien. També es reprodueix l'altra escena baixa, a 4,52° (retall fora de l'aurèola): 27,92 en ambdues versions. Es mantenen la resta de comprovacions del control, la previsualització temporal i la resplendor solar.

**Estat inicial del control:** la prova comprova que «Llum lunar del cel» apareix premut i que el contrast lunar ja s’aplica a ull nu abans de fer-hi clic. Després desactiva el control per verificar el cas de referència sense claror.

**Reproducció:** `TERRALAB_LUNAR_TEST_URL=http://127.0.0.1:14398 node frontend/src/tests/lunar_sky.browser.mjs`, amb nuclis SPICE. Per mesurar la base amb la mateixa prova, definiu `TERRALAB_AUREOLE_REFERENCE=1`. `TERRALAB_LUNAR_EVIDENCE_DIR` desa les captures.
