# Comparativa històrica: claror de la Lluna baixa

> El model híbrid d’aquesta comparativa s’ha substituït després de contrastar-lo amb la fotometria publicada. Vegeu [dispersió i exposició actuals](validacio-dispersio-exposicio.md).

![Mateixa zona de cel amb la claror anterior i la corregida, i amb el control desactivat](claror-lluna-baixa.webp)

La fase i la distància ja entraven a la magnitud aparent. La discrepància era a l’horitzó: la massa d’aire de Krisciunas–Schaefer al tram lunar satura a 5, però la de Kasten–Young que feia servir el disc ja és d’uns 11,1 a 4,52°. Això deixava massa claror atmosfèrica al voltant d’un disc atenuat.

Python publica la profunditat òptica zenital RGB. El canal V (verd) ara és l’entrada compartida del disc i del terme lunar incident. S’aplica `exp(−τV · X_Kasten–Young)` un sol cop al flux de la font. El perfil angular i el terme KS de dispersió cap a la direcció del cel es mantenen. És una aproximació, no una integració atmosfèrica tridimensional ni una mesura fotomètrica. La llum directa al terreny, Bortle i la UI no canvien.

## Comparativa a l’entrada real

Chromium/SwiftShader contra [`f00a186`](https://github.com/ArcadiaLliure/TerraLab3D/tree/f00a18641044c98f811d470bad63d5066cd8def4). Observador per defecte al Priorat (41,2124° N, 0,8073° E), 22-12-2026 a les 05:04:00 UTC, Lluna a 4,52° (magnitud V −12,18), Sol a −24,58°, Bortle 4. Mateixa vista de 30° centrada a 18° d’altura i 12° a l’est de l’azimut lunar, amb el mateix retall de 320 × 160. Es prova el fons, no el disc. Nuclis mínims DE440s, LSK i PCK, sense DEM real. Les xifres següents són mitjanes del canal verd de sortida sRGB de 8 bits, no radiància.

| Cas | Abans | Ara |
|---|---:|---:|
| Lluna baixa, claror activada | 51,73 | 32,68 |
| Lluna baixa, claror desactivada | 21,02 | 21,02 |
| Lluna alta (75,84°), claror activada | 58,33 | 58,33 |

En el cas baix, el factor de font passa de 5973,05 a 1331,83 (un 22,3 % de l’anterior), mentre que el color final disminueix de manera no lineal. La previsualització temporal conserva la direcció lunar i el commutador de claror continua sent independent de la llum directa del terreny. Proves: `lunar_sky.browser.mjs` en ambdues versions, suite frontend, compilació, 16 proves Python de la il·luminació i la claror i validador documental.
