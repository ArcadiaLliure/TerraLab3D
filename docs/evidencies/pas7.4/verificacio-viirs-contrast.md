# Verificació de la subfita 7.4 — 2026-11-22

Acta històrica de la primera integració, quan el mode automàtic només exposava l'estat de la consulta. Vegeu la [v1 heurística](v1-visual/README.md) i la [validació visual vigent](xocl-2024/README.md).

## Font local

S'ha obert la variant `opengeohub-2024` instal·lada i s'han comprovat el TIFF i els manifests del gestor. Fitxer de 63.713.625 bytes, MD5 `0b976892d40c2d0d99177c727289eaf2`, SHA-256 `e6edde68952052f8c53050e2ce7082bab08ddd0e15a696f999215e2d57194c53`. Rasterio ha confirmat EPSG:4326, 86.400 × 35.849, NoData −32768, `scale=10`, `offset=0`, amb unitat absent i latituds −62,00083° a 87,37°. Atribució i llicència de la variant al [registre OpenGeoHub](https://zenodo.org/records/17294744) i a l'[homologació prèvia](../pas7.1-a/homologacio-font-viirs-2026-09-20.txt).

La consulta opera sobre el derivat verificat a la biblioteca local. La capa de 2020 i les metadades `cf_cvg` d'EOG no s'han usat per inferir cobertura del producte 2024.

## Consulta espacial real

| Coordenades WGS84 | Píxel local descodificat | Índex espacial exploratori, unitats relatives × m² | Resultat |
|---|---:|---:|---|
| 41,40° N, 2,17° E | 610 | 3,89 × 10¹¹ | Pendent de calibratge |
| 41,83° N, 2,42° E | 0 | 2,03 × 10¹¹ | Pendent de calibratge |
| 42,40° N, 0,60° E | 0 | 2,71 × 10¹⁰ | Pendent de calibratge |
| 36° N, 4,30° O | 0 | 2,98 × 10¹⁰ | Pendent de calibratge |
| 67,85° N, 20,23° E | 720 | 2,75 × 10¹⁰ | Pendent de calibratge |
| 72,01° N, 179,99° E i O | 0 als dos costats | 0 als dos costats | Pendent de calibratge |
| 85,90° N, 179,90° E | NoData | — | Cel·la sense dades |
| 70° S, 0° | Fora del raster | — | Fora de cobertura |

En els cinc primers casos, el factor 128 a 180 km varia entre −23,4% i +22,8% respecte del factor 32. El factor 512 varia entre −88,7% i +43,7%. Amb factor 32, canviar el radi de 180 a 120 km varia de −64,5% a −6,6%, i a 240 km de +3,3% a +57,4%. Aquesta sensibilitat impedeix atribuir a l'índex una convergència validada amb aquesta mostra. Els tres casos amb píxel zero però índex positiu verifiquen que la consulta integra l'entorn.

Amb `perf_counter`, 40 ubicacions entre 41,25° i 41,64° N a 2,17° E, sota càrrega de les proves locals. Consulta amb camp obert i sense encert de cau, P50 21,31 ms i P95 25,01 ms. Repetició amb encert de cau, P50 1,56 ms i P95 2,00 ms. Primera consulta, inclosos hashes i obertura del camp, 317,89 ms. Es mesura l'adaptador. El pressupost complet de canvi d'ubicació, RAM i GPU queda pendent.

## Verificació integrada

- `python -m pytest backend/tests -q` amb `PYTHONPATH=backend/src`. 283 proves superades.
- `npm --prefix frontend test` i `npm --prefix frontend run test:viirs-card`. Totes les suites i la prova de la targeta de recurs en navegador han passat.
- El servidor de l'entrypoint va executar-se amb la biblioteca real i l'estat de sessió aïllat, en un port local de prova. `node frontend/src/tests/viirs_contrast.browser.mjs` amb `TERRALAB_VIIRS_TEST_URL` ha verificat a Chrome el camí WebSocket i la UI. Casos: Barcelona, fora de cobertura, retorn, Bortle 1/4/7/9 i desactivació. El navegador ha rebut 278 bytes de metadades d'estimació i ha conservat el catàleg inicial. No s'han observat errors de pàgina ni de compilació de shaders en aquest recorregut.
- La paritat del llindar d'alfa, els contrastos manuals i l'oclusió per DEM tenen cobertura de regressió. Queda pendent l'homologació visual del contrast amb una magnitud límit automàtica calibrada.
- La compilació esbuild i el validador d'esquelet han passat. La comprovació global de tipus encara mostra errors de la base en previsualització temporal, proves antigues de l'atmosfera, càmera i llums terrestres. El validador documental reconeix la nova subfita i els seus enllaços recíprocs. Queden tretze incidències documentals prèvies a la subfita, dues detectades en validar els identificadors dels títols en lloc dels noms dels fitxers.

## Bloqueig científic

La font local té escala relativa. No s'ha pogut acreditar una mostra de mesures SQM/CCD i de magnitud límit visual compatible amb l'any, la banda, la geometria zenital i els filtres de qualitat necessaris. Globe at Night és una font candidata de dades de camp. Els seus registres s'han de qualificar i comprovar com a conjunt independent abans de fer-ne un calibratge. No hi ha biaix, RMSE ni incertesa mesurats, i els camps automàtics de SQM, Bortle i magnitud límit es publiquen nuls.
