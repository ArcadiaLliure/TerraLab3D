# Dispersió lunar i exposició de referència a ull nu

> Evidència històrica del model anterior. El perfil vigent i el seu procediment de prova es descriuen a la [validació cromàtica](validacio-dispersio-cromatica.md).

**Base:** [`b6df1fe`](https://github.com/ArcadiaLliure/TerraLab3D/tree/b6df1fe459e6703a7b65291155a0f747d4dd80e6). **Abast:** estimació empírica en banda V amb cel serè i presentació aproximada en una pantalla sRGB. No s'ha usat una foto RAW ni es calibra el temps atmosfèric del Priorat.

El perfil de camp ample es manté. Per a la revisió posterior del camp de fins a 10° i les seves captures, vegeu [Aurèola de la Lluna alta](validacio-aureola.md).

## La llum dispersada no és la llum directa del disc

El disc conserva la seva extinció cromàtica Rayleigh/Ångström i la massa d'aire de Kasten–Young. El model de claror dispersada torna a usar la massa d'aire de Krisciunas–Schaefer als seus dos factors empírics. Una part de la dispersió es produeix en altura, sense que la llum incident segueixi el recorregut del disc fins a l'observador. No s'atenua la mateixa llum dues vegades.

[KS91, taula 1 i secció 3](https://articles.adsabs.harvard.edu/pdf/1991PASP..103.1033K): el 4 de gener de 1991 es va mesurar l'extinció local V (`k=0,116 mag/massa d'aire`). Comparació en nanolamberts de **la contribució lunar aïllada**, sense fons nocturn:

| Altura lunar | Separació del camp | Mesura | Model híbrid anterior | Model actual |
|---:|---:|---:|---:|---:|
| 8° | 68° | 206 | 139 | 186 |
| 10° | 45° | 380 | 289 | 350 |
| 16° | 16° | 1255 | 1144 | 1221 |

Aquestes dades provenen del mateix estudi que va ajustar el model empíric. Serveixen de regressió, no d'homologació independent al Priorat. [Jones et al. (2013)](https://arxiv.org/abs/1310.7030) expliquen l'alternativa espectral amb els dos camins òptics integrats a diferents altituds. És una referència de disseny; TerraLab3D no implementa ni afirma haver reproduït el model complet de Cerro Paranal. Tampoc es dedueix la quantitat d'aerosols del Bortle.

## De la luminància a la pantalla

Fons natural de referència (21,50 mag/arcsec² V) i llum lunar dispersada s'afegeixen en una mateixa escala de luminància. Una sola exposició segueix l'escala de contrast de [Ward (1994)](https://eta.lbl.gov/publications/contrast-based-scalefactor-luminance): `m = [(1,219+(Lmax/2)^0,4)/(1,219+Ladapt^0,4)]^2,5`. Es pren el zenit natural per aproximar l'adaptació, sense reaccionar al moviment de la càmera. El blanc de [referència sRGB](https://registry.color.org/rgb-registry/files/sRGB.pdf) és 80 cd/m²; la llum visible V es projecta en gris neutre, no en un espectre inventat. No s'ha calibrat la pantalla de l'usuari, l'adaptació real dels seus ulls ni el fons artificial. La capa Bortle/VIIRS anterior continua separada. No canvien el disc directe, la llum sobre el terreny, les ombres, el mode telescopi ni el sensor fotogràfic.

## Comparativa de l'escena del 21 de novembre

Chromium/SwiftShader contra la base, amb la mateixa posició aproximada (observador per defecte al Priorat), data 21-11-2026 a les 02:08:35 UTC, camp horitzontal de 82° i vista a 16,3° d'altura. Lluna a 8,73°, Sol sota el crepuscle astronòmic. Azimut de la captura 271,7°; les altres direccions mantenen l'altura i canvien la separació central. Nuclis mínims DE440s, LSK i PCK. Sense DEM i catàlegs locals complets: comparativa del fons, no una rèplica pixel a pixel de la captura de l'usuari.

![Fons del cel abans i després, a la vista de la captura i a 45° i 90° del disc lunar](claror-novembre-abans-despres.webp)

Mitjana del canal verd de sortida sRGB de 8 bits, mateix retall de 320 × 160; **no** són valors fotomètrics:

| Direcció del centre de la vista | Abans | Després |
|---|---:|---:|
| Vista de la captura (uns 7,6° de la Lluna) | 42,30 | 28,99 |
| Separació de 45° | 30,38 | 23,52 |
| Separació de 90° | 24,90 | 20,62 |
| Separació de 90°, amb claror lunar desactivada | 18,85 | 18,85 |

El nou fons amb Lluna és visualment més fosc sense falsejar a la baixa la dispersió física. Les mostres apagades poden quantitzar al mateix valor de 8 bits.

Reproducció: `TERRALAB_LUNAR_TEST_URL=http://127.0.0.1:14398 node frontend/src/tests/lunar_sky.browser.mjs`. Podeu indicar `TERRALAB_LUNAR_BASELINE=1` per comparar amb el servidor de la base i `TERRALAB_LUNAR_EVIDENCE_DIR` per obtenir les captures.

## Límits i comprovacions

La contribució de la Lluna al fons disminueix en allunyar-se del disc i és desactivable. El cel fosc de referència no es tracta com a negre físic. Proves: 19 proves Python de claror i il·luminació, compilació, suite frontend i comprovació amb el servidor i el navegador. El calibratge absolut local, els aerosols reals i la resposta visual individual continuen pendents.
