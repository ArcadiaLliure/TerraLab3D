# Llum direccional i ombres locals sobre el DEM

**Base:** [`e5581c7`](https://github.com/ArcadiaLliure/TerraLab3D/tree/e5581c7afa0aca8e86b1c45e370f025bd540cdf0). El compositor ja envia un llum lunar direccional amb fase i distància incorporades a la magnitud, transmissió atmosfèrica i atenuació per eclipsi. Aquest canvi no n'altera el guany: fa que el relleu DEM proper també pugui projectar una ombra. Es manté la qualitat d'ombres seleccionada i s'exclouen la geometria de l'horitzó llunyà i els faldons de costura de les tessel·les del quadtree. La llum directa no depèn de «Llum lunar del cel».

## Proves a exposició fixa

Chromium/SwiftShader, 620 × 480. El mateix material, llum direccional, mapa d'ombres i camí de càrrega de tessel·les de TerraLab3D dibuixen totes les captures. La claror de cel està fora de la prova; es manté el Sol apagat. No es canvien l’exposició ni els materials entre les tres modalitats: sense Lluna, amb Lluna i DEM només receptor, i amb Lluna i DEM receptor i emissor d’ombres. «Només receptor» reprodueix el comportament anterior en aquest muntatge; no és una captura independent de l'antiga aplicació amb dades de l'usuari.

- **Carena sintètica:** Lluna a azimut 90° i altura 30°. En activar el llum, la vall puja d'1 a 5 nivells del canal verd sRGB de 8 bits. En permetre la projecció d'ombra, la vall torna a 1 i la zona exposada conserva prop de 5,25 (6 sense el mapa). Els valors són píxels, no lux.
- **Mostra de DEM real al Priorat:** 41,2698398° N, 0,8375788° E. Mostra local de 320 × 320 m amb graella a 5 m, remostrejada de les tessel·les [Mapzen Terrain Tiles, registre AWS](https://registry.opendata.aws/terrain-tiles/) de nivell 14 (x=8230, y=6125–6126) en format Terrarium. Font consultada; la resolució de la graella de prova no és la resolució nativa del model. Lluna de prova a azimut 330° i altura 33°, no una predicció per a aquella data. No inclou albedo calibrat, el paquet DEM local de l'usuari ni una execució sobre GPU de maquinari. La lectura WebGL dona 284.731 píxels amb un guany de com a mínim 3/255 en verd amb la Lluna i 3.482 amb una caiguda d'almenys 3/255 en activar la projecció del DEM. El pedaç exposat puja d'1 a 10 i es manté a 9,55 amb ombres actives. El pedaç interpretat com a ombra passa d'1 a 5 amb el llum i baixa a 4,02 quan el relleu projecta. L'efecte és subtil a la mostra real.

![Llum lunar direccional amb DEM només receptor](dem-priorat-nomes-rep.webp)

![Mateixa llum i exposició amb el DEM projectant i rebent ombres locals](dem-priorat-projecta.webp)


**Reproducció:** `CHROME_BIN=<Chromium> node frontend/src/tests/lunar_terrain_shadows.browser.mjs`. Sense dades externes executa la carena sintètica. Per reproduir el cas del Priorat, apileu els PNG Terrarium y=6125 i 6126 (nord a dalt) i descodifiqueu `R×256+G+B/256−32768`. Centre de la pila: fila 379, columna 30 (índex zero); remostreig bilineal amb escala local Web Mercator a latitud 41,28°. Exporteu `axisM` de −160 a 160 en passos de 5, `elevationsM` de sud a nord i d'oest a est (alçades relatives al centre), `azimuth:330` i `altitude:33` a un JSON i indiqueu-lo amb `TERRALAB_MOON_TERRAIN_GRID`. `TERRALAB_MOON_TERRAIN_EVIDENCE_DIR` desa les captures.
