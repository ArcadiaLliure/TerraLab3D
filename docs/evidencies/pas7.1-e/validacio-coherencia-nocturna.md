# Disc lunar, cel nocturn i contrast local a ull nu

> Evidència històrica pel que fa a la presentació del disc a ull nu. El [revelat lunar vigent](validacio-revelat-disc-lunar.md) conserva els canvis del cel i dels estels, però elimina el guany específic del disc visual.

## Auditoria

| Base | Resultat de la revisió |
| --- | --- |
| `261be1f` | L’atenuació angular del perfil empíric ja no és la via executada; el canvi següent el va reemplaçar. No s’hi ha tornat ni s’ha recuperat cap aurèola de radi fix. |
| `b5b7d21` | Rayleigh i Henyey–Greenstein estan normalitzats per estereoradiant. La magnitud integrada V es divideix per la referència de superfície i pels segons d’arc quadrats per estereoradiant; la integral de Beer–Lambert cobreix el camí incident i l’emergent. Es conserva aquesta aproximació homogènia de dispersió simple, sense reflectància múltiple, boira explícita ni calibratge local d’aerosols. |
| `f166ab9` | El disc ja partia de la magnitud V i l’àrea angular amb una sola extinció; ni la fase ni l’atenuació canviaven l’alfa a ull nu. El seu compressor no era el del fons. A més, el filtre d’estrelles estimava el fons artificial a partir de l’SQM/NELM, però el fons que es pintava utilitzava un altre guany, `0,024 × brillantor normalitzada`. El fons natural tampoc no tenia el mateix perfil que al selector. Això separava el que es veia del que s’estava fent servir per aplicar el contrast. |

## Què canvia

- **Cel i contrast.** Amb la mateixa referència de banda V (21,5 mag/arcsec²), el fons nocturn a ull nu suma el fons natural direccional de la capa d’airglow i l’excés artificial zenital estimat, més la radiància lunar dispersada si està activada. El Bortle no entra a la profunditat d’aerosols. El fons artificial manual/SQM no és un mapa de resplendors urbans. El buffer angular VIIRS sense calibrar i la paleta solar de crepuscle conserven les seves vies separades: sumar-los com si fossin cd/m² mesurats seria enganyós. Tampoc s’ha refet la visibilitat solar del crepuscle.
- **Color visible i exposició.** L’RGB físic és una aproximació espectral de tres canals. En pantalla, només la llum difusa molt feble es mostra progressivament menys saturada, amb una interpolació logarítmica entre els límits de treball escotòpic i fotòpic de CIE 191. No és un càlcul CIE complet: es conserva el valor V perquè aquesta conversió no alteri la radiància ni el llindar. El fons usa el guany de Ward amb una referència d’adaptació zenital sense Lluna, fixa quan es commuta la claror. El disc nocturn usa la mateixa família de transformació, amb adaptació local a la mitjana transmesa i una espatlla contínua que deixa marge abans del blanc. No s’afegeix enlluernament ocular, bloom ni mida aparent. Els modes instrumentals es mantenen.
- **Disc i estrelles.** El disc rep `T_RGB` una sola vegada. A ull nu l’extinció V de les estrelles usa el mateix coeficient V de columna que el disc; no canvia en commutar la claror. La resta del límit estel·lar afegeix només la pèrdua incremental de contrast: `2,5 log10(I_llindar(fons + Lluna) / I_llindar(fons))`. Pren el tram escotòpic de Crumey i una continuació fotòpica monòtona i contínua, no una calibració perceptiva individual. La contribució es calcula en cada direcció, tant al shader com al selector. L’oclusió geomètrica pel disc és una prova separada i roman activa sense resplendor.
- **Invariant.** No hi ha canvis als planetes, als marcadors o etiquetes, a les efemèrides, al terreny ni a la il·luminació directa. Es mantenen materials i LUT persistents. Els canvis de color que es descriuen són per a la visió a ull nu, no per a la fotometria de sensor.

## Contrast independent

Es van calcular vuit geometries de la taula 1 de [Krisciunas i Schaefer (1991)](https://articles.adsabs.harvard.edu/pdf/1991PASP..103.1033K), amb el coeficient publicat per al 4 de gener i el valor de referència de l’article per a les altres nits. El model de TerraLab3D conserva l’ordre angular de la sèrie del 4 de gener, però **subestima** la llum dispersada en diversos punts; exemples en nL de contribució lunar aïllada:

| Separació | Observació | Model TerraLab3D | Equacions KS91 |
| ---: | ---: | ---: | ---: |
| 9° | 1557 | 947 | 1824 |
| 16° | 1255 | 684 | 1221 |
| 24° | 1087 | 474 | 751 |
| 45° | 380 | 270 | 350 |
| 53° | 354 | 230 | 282 |
| 69° | 329 | 175 | 204 |
| 22° (1990-12-28) | 833 | 846 | 965 |
| 88° (1990-02-12) | 308 | 243 | 296 |

Són mostres externes, no un ajust al Priorat. No s’ha utilitzat el color d’una fotografia o la menor saturació del cel per justificar un multiplicador sobre la radiància. [Winkler (2022)](https://arxiv.org/html/2205.07773) avala la forma angular, no aquest perfil d’aerosols; [Jones et al. (2019)](https://doi.org/10.1051/0004-6361/201833759) documenta la dependència espectral. [Crumey (2014), §2.2 i §3.1](https://arxiv.org/html/1405.4209), [Ward (1994)](https://eta.lbl.gov/publications/contrast-based-scalefactor-luminance) i [CIE 191:2010](https://cie.co.at/publications/recommended-system-mesopic-photometry-based-visual-performance) són fonts de la transferència i el llindar. La [posta lunar fotografiada des de l’Armazones](https://www.eso.org/public/images/potw1023a/) és un contrast qualitatiu del limbe i del color càlid amb relleu real; la lent de 500 mm, el crepuscle i el processament no permeten calibrar l’escala d’una vista de 120°.

## Matriu de proves

[CSV de 864 mostres](matriu-fotometria-nocturna.csv): 6 altures lunars (2°, 5°, 10°, 20°, 45°, 80°), 3 Bortle (1, 4, 8), 3 fases (angles de fase 0°, 90°, 150°), 2 terboleses (2,5 i 6) i claror activada/desactivada. Cada configuració té tres azimuts a altura constant i una mostra al zenit, amb la mateixa magnitud, mida i exposició de referència d’una comparació a l’altra. El CSV separa transmissió RGB, luminància V mitjana del disc després de l’extinció, fons sense Lluna, contribució lunar i magnitud límit. Són sortides del model, no lectures de camp.

Exemple: Lluna plena a 20°, Bortle 4 i perfil de referència. A la mateixa altura, la claror dispersada estimada és 0,03874 cd/m² V a 4,70° del disc i 0,00521 cd/m² V a 83,28°. Es passa d’un límit de 5,62 sense claror a 3,67 a prop i 4,83 lluny. Al navegador en WebGL, amb fase, exposició i altura iguals, una estrella de magnitud 4,25 és visible a les dues direccions sense claror; en activar-la, queda sota el llindar a prop però no lluny. Una estrella darrere el disc queda oculta fins i tot sense claror. Les 216 configuracions també es renderitzen amb els materials reals del fons i del disc i el mapa LROC; verifiquem la independència del senyal verd del disc, restant en lineal el fons de cadascuna (tolerància del búfer sRGB de 8 bits). Es repeteixen dia, crepuscle, atmosfera desactivada, umbra lunar, silueta d’eclipsi solar i gran angular.

## Comparació amb el simulador i límits

Captures de la mateixa vista al Priorat (41,2124033° N, 0,80727217° E), al temps congelat: 25/11/2026 a les 18:05:08 UTC, FOV 46,3°, azimut 62,8° i altura de vista 13°; a les 18:16:02 UTC, FOV 120°, azimut 56° i altura 35,3° (data inferida de la primera captura; coincideix amb la geometria de la segona). Es va alternar el control real de la interfície sense moure la càmera. Nuclis SPICE DE440s i orientació lunar MOON_ME_DE421, albedo NASA LROC 8K i normals LOLA reals. Altures lunars obtingudes: 8,934° i 10,683°. Amb el DEM de prova, l’altura efectiva és d’uns 373,8 m. S’ha utilitzat relleu [Copernicus GLO-30](https://registry.opendata.aws/copernicus-dem/), no la peça local de 375,9 m de la captura original. No es disposava de la mateixa biblioteca estel·lar/SIMBAD-Gaia, de VIIRS ni dels mateixos recursos planetaris. Les captures mostren el comportament del disc i del fons, però no són una homologació del camp estel·lar original ni del rendiment en GPU.

A la vista de 46,3° amb claror, en mostres sRGB 7 × 7 de la mateixa captura (RGB de 8 bits, no radiància), el cel prop de la Lluna passa de (44, 40, 35) a (35, 33, 32); una mostra allunyada passa de (35, 35, 33) a (24, 24, 24). Al disc, la mostra passa de (212, 174, 120) a (242, 198, 138). El cel es veu menys marró alhora que conserva un gradient; el disc baix continua càlid. No es pot extrapolar la diferència a diferents monitors.

- Vista de 46,3° amb claror: [abans](coherencia-lluna-baixa-abans.webp) · [després](coherencia-lluna-baixa-despres.webp).
- Vista de 120°: [abans amb claror](coherencia-120-abans-amb.webp) · [després amb claror](coherencia-120-despres-amb.webp) · [després sense claror](coherencia-120-despres-sense.webp).

La bateria del frontend, la compilació i la matriu WebGL passen. Amb el conjunt reduït de recursos, l’execució de backend (claror lunar, observació, sistema solar i esdeveniments) dona 62 passades, 2 omeses i 10 fallades, les mateixes 10 que a `f166ab9` amb el mateix entorn i recursos. No es presenten com a proves superades les de textures/nuclis complets ni les de contactes i limbe que no es reprodueixen amb aquests recursos. `typecheck` conserva els 11 errors previs.

**Reproducció:** [matriu numèrica](../../../frontend/src/tests/lunar_night_matrix.mjs) amb `TERRALAB_PYTHON`, `TERRALAB_LUNAR_MATRIX_CSV` i `TERRALAB_LUNAR_MATRIX_FIXTURES`. La [prova WebGL](../../../frontend/src/tests/lunar_disc_atmosphere.browser.mjs) usa `CHROME_BIN`, `TERRALAB_LUNAR_ALBEDO` i la mateixa ruta de fitxacions; `TERRALAB_LUNAR_EVIDENCE_DIR` activa les captures. La [reproducció amb l’aplicació](../../../frontend/src/tests/lunar_night_scene.browser.mjs) usa també `TERRALAB_LUNAR_TEST_URL`. La validació amb el catàleg original i la comparació fotomètrica local amb observació instrumental queden pendents al Pas 38.
