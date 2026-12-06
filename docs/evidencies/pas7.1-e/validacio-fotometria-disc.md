# Disc lunar: escala fotomètrica i contrast estel·lar

> Evidència històrica de `f166ab9`. Per a la resposta vigent del fons i del contrast, vegeu la [revisió de coherència nocturna](validacio-coherencia-nocturna.md).

## Canvi a ull nu

El mapa LROC aporta detall relatiu i no és una escala de lluminositat de pantalla. El model estima la luminància mitjana V del disc a partir de la magnitud aparent topocèntrica dividida per l’angle sòlid del disc i una referència de 21,5 mag/arcsec². La magnitud ja incorpora distància i fase. Per distribuir-la sobre la superfície sense tornar a aplicar la fase, es divideix per la mitjana d’il·luminació d’una esfera Lambertiana a l’angle de fase corresponent; la forma il·luminada es conserva en el renderitzador. La mitjana V de referència del mapa (0,3774) s’ha integrat en RGB lineal amb pes Lambert i projecció, centrada a (0°, 0°) selenogràfics. El material de reserva usa el seu albedo uniforme.

L’extinció RGB s’aplica una sola vegada, abans d’ajustar el disc a la pantalla de referència. L’adaptació visual és un guany comú derivat de la mitjana atenuada: evita embarrar el relleu amb una compressió diferent a cada píxel. Només les llums altes reben una compressió suau que manté les proporcions RGB; la radiància de cel es compon després. És una presentació visual de referència, no un monitor o un detector calibrat. La correcció es limita a la nit a ull nu, amb entrada progressiva des del crepuscle; s’esvaeix amb una fase extrema o quan falten dades fotomètriques vàlides. El perfil d’ombra d’eclipsi lunar, les ocultacions, la superfície, el limbe, la mida, la llum directa, els planetes i el model de dispersió no es reescriuen.

La pèrdua incremental del límit estel·lar es calcula ara com `1,25 log10(1 + L_lunar / L_fons)`. El denominador usa una projecció direccional de la capa natural de referència a 90 km, atenuació atmosfèrica relativa i el fons artificial zenital si es pot estimar a partir de l’SQM o dels modes manuals. L’SQM no es transforma en aerosols; tampoc es considera el fons zenital com un mapa fotomètric angular de llum artificial. El mode automàtic sense SQM torna al fons natural. El shader i la selecció a ull nu fan el mateix càlcul; telescopi i fotografia no fan servir aquesta penalització visual. El color i la intensitat del cel renderitzat no canvien amb aquest ajust del límit.

Fonts consultades: [NASA CGI Moon Kit, mapa LROC 2025 sRGB](https://svs.gsfc.nasa.gov/4720/), amb el SHA del [manifest](../../manifests/nasa-cgi-moon-kit-lro-lola-2025.json); [Crumey, llindar de contrast visual](https://doi.org/10.1093/mnras/stu992), sense adoptar una calibració perceptiva absoluta. La relació inversa NELM–SQM manual és la de [la funció de domini existent](../../../backend/src/terralab3d/domain/light_pollution/calculations.py).

## Proves controlades

Chromium/SwiftShader amb materials reals, albedo LROC derivat a 2.048 × 1.024 del TIFF NASA, sense DEM ni mapa de normals. Disc sintètic ple a azimut constant, magnitud V −12,5, diàmetre 0,5°, cel nocturn amb claror lunar dispersada desactivada, mateixa exposició i camp de 1,25°. Cada parella conserva altura, textura, fase i geometria. Mitjana verda sRGB de 8 bits al centre, no mesura fotomètrica:

| Altura lunar | Presentació anterior | Presentació calibrada |
| --- | ---: | ---: |
| 2° | 24 | 124 |
| 5° | 67 | 176 |
| 15° | 129 | 216 |
| 30° | 163 | 232 |
| 60° | 171 | 234 |

A 120° de camp horitzontal, a 5° i en una finestra de 1.806 × 960 píxels, la mostra de 14 × 14 centrada al disc passa de 12,18 a 19,21 en verd; el fons rere el disc segueix a 9,00. No es pot resoldre el mateix detall que en la vista estreta. En les altres proves es verifica la dependència de la magnitud, l’invariància del fons, l’ombra d’eclipsi, la composició diürna i crepuscular i l’oclusió del Sol. La prova de contrast compara fons fosc i brillant amb la mateixa radiància lunar i verifica paritat amb el selector.

![Lluna a 5° abans, vista de detall](disc-5-graus-abans.png)
![Lluna a 5° després, vista de detall](disc-5-graus-despres.png)

[Camp de 120° abans](disc-camp-ample-abans.png) i [després](disc-camp-ample-despres.png).

Reproducció: [prova WebGL del disc](../../../frontend/src/tests/lunar_disc_atmosphere.browser.mjs), amb `CHROME_BIN` i `TERRALAB_LUNAR_ALBEDO` apuntant al mapa JPEG equirectangular sRGB. `TERRALAB_LUNAR_EVIDENCE_DIR` desa les captures. [Prova del contrast i la selecció](../../../frontend/src/tests/lunar_sky.test.ts). No s’han reproduït les textures ni el camp estel·lar complet de la captura de l’usuari.
