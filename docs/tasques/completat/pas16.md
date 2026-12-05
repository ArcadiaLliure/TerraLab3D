# Pas 16 — Terreny 3D retingut, tiles, LOD i picking

> **Estat:** completat. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** terreny 3d retingut, tiles, lod i picking implementat, verificat i observable en el repositori.

## Descripció funcional

L’escena conté muntanyes, valls i relleu 3D navegable al voltant de l’observador, amb tiles persistents, LOD, llum i picking.

## Fonts a consultar

- `TerraLab/terrain/overlay.py`
- `TerraLab/terrain/overlay_mixins/*`
- `TerraLab/terrain/render/*`
- `TerraLab/terrain/raycast.py` i geometria
- `TerraLab/terrain/worker.py`
- `TerraLab/ui/widget_controls_builder.py` — relleu 3D, capes i profunditat

## Objectiu

Completar aquesta vertical funcional de punta a punta, mantenint la separació de responsabilitats i sense anticipar funcionalitats posteriors que no siguin imprescindibles.

## Dependències

**Depèn de:**
- [Pas 15 — Elevació real, perfil d'horitzó i oclusió](pas15.md)

**En depenen:**
- [Pas 17 — Superfície categòrica, estils i refinament visual](pas17-superficie-progressiva.md)
- [Pas 28 — Descobriment de DEM multiproveïdor](../pendent/pas28-dem-multiproveidor.md)
- [Pas 38 — Homologació final, recuperació i rendiment](../pendent/pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** Models, coordinadors i renderers Three.js del repositori.
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Integració domini Python → bridge de missatges/binari → escena Three.js persistent.

## Errors, cancel·lació i recursos

Gestió de recursos amb `dispose()`, cancel·lació cooperativa i degradació controlada en cas d'absència de dades.

## Tasques

- [ ] Definir tiles, bounds, malles, normals, índexs i versions renderer-neutral.
- [ ] Extreure triangulació i càlcul de normals dels camins QPainter.
- [ ] Definir LOD per error de pantalla, distància i pressupost.
- [ ] Dividir el terreny en recursos persistents substituïbles.
- [ ] Transferir buffers binaris sense Base64.
- [ ] Implementar registre, referències i dispose de tiles GPU.
- [ ] Carregar i descarregar tiles segons visibilitat sense reconstruir tota la malla.
- [ ] Implementar frustum culling i límits de memòria.
- [ ] Implementar il·luminació solar/lunar i boira per distància com a materials/uniforms.
- [ ] Implementar mode relleu 3D i compatibilitat amb silueta per distància.
- [ ] Implementar picking de superfície i coordenada del punt impactat.
- [ ] Gestionar canvi de profunditat, qualitat i precisió amb cancel·lació.
- [ ] Mostrar progrés i estat del terreny.
- [ ] Comparar geometria i visibilitat amb TerraLab.

## Criteri de sortida

La càmera pot navegar sobre un terreny real sense reconstrucció global per frame; tiles, LOD, llum, boira i picking funcionen; la memòria es manté dins pressupost.

## Proves i evidències obligatòries

- [ ] Vídeo de navegació amb càrrega/descàrrega de tiles.
- [ ] Captures de diferents profunditats i LOD.
- [ ] Mètriques de triangles, draw calls, memòria i temps de tile.
- [ ] Prova de cancel·lació en canviar d’ubicació.

## Fora d'abast

Els materials de cobertura categòrica arriben al pas següent.

## Instrucció per a Codex

Pas 16 completat amb èxit. Consultar el següent pas assenyalat a `docs/README.md`.

## Treball pendent

Cap després del criteri de sortida.

## Annex de paritat DEM

TerraLab s’utilitza només com a oracle de comportament. La implementació de
TerraLab3D disposa d’un perfil d’horitzó obtingut del DEM real, una malla DEM
resident i un fallback visual transparent quan no hi ha autoritat DEM.

### Capacitats verificades

- L’arrel de dades és configurable i el DEM es resol a `data/earth/elevation`.
- `RasterioElevationAdapter` agrupa fonts per resolució, aplica memòria cau LRU,
  interpolació bilineal i fallback entre bandes sense convertir `nodata` en relleu.
- La curvatura usa `R = 6.371.000 m` i la refracció opcional `R_eff = 7R/6`.
- El radi manual d’1 a 530 km es conserva sense degradació científica silenciosa.
- El perfil binari versionat governa l’oclusió de cossos, estrelles i cel profund.
- La malla visual és un quadtree de tessel·les DEM binàries amb la convenció
  `X=E, Y=Up, Z=-N`. Els quatre nivells propers fan servir 64 × 64 cel·les
  i comencen a 5 m de pas. Els nivells llunyans fan servir 32 × 32 cel·les.
- La selecció prioritza el pas projectat segons la distància, l'altura
  i el camp visual. Una tessel·la pare es manté visible mentre es preparen
  les quatre filles. Les faldilles de vora tanquen les juntes de resolució.
- La col·lisió consulta el nivell més fi que hi ha al cau per a cada punt.
  El Goto comprova el recorregut i recalcula la ruta si es refina el relleu
  durant el trajecte. Els buits temporals de mostreig permeten mantenir el vol.
- La geometria DEM no es barreja amb la cobertura categòrica; aquesta
  responsabilitat correspon al Pas 17.

### Ombres locals del relleu

El relleu proper projecta ombres dels llums direccionals solar i lunar quan s'activen les **Ombres locals**. El mapa d'ombres reutilitza les tessel·les detallades existents i exclou els faldons de costura del quadtree; no és un càlcul d'ombra panoràmica ni modifica el perfil d'horitzó. [Comparativa i reproducció](../../evidencies/pas8/ombres-dem-llum-lunar.md).

### Mesura de referència

La càrrega publica cada tessel·la a mesura que es resol, amb un límit de
172 tessel·les visibles i un cau de 448 entrades. Els moviments de càmera
reutilitzen les tessel·les comunes. Les malles amb pas de 160 m o superior
poden consultar previsualitzacions NPY de 60 m. El perfil científic d'horitzó
consulta el DEM original i conserva un indicador de progrés propi. La
cobertura de la malla es calcula amb la superfície DEM dins del radi.
[Prova WebGL de vol, aterratge i tessel·les](../../evidencies/navegacio-cel/README.md#terreny-per-tesselles-i-vol-continu)

Mesura històrica per a l’escena `41.21240330896238, 0.8072721734579367` amb radi 150 km i pas 0,5°.

| Mètrica | Resultat |
| --- | ---: |
| Cobertura del perfil DEM | 100 % |
| Rajos científics | 720 |
| Cocció de l’horitzó | 20,436 s |
| Temps total amb malla | 33,243 s |
| Vèrtexs de malla | 268.209 |
| Índexs / triangles | 1.604.184 / 534.728 |
| Transferència de malla | 14.999.424 B |
| Pic RSS del procés | 379.854.848 B |

### Millores pendents relacionades

Aquestes millores no invaliden la vertical funcional del Pas 16, però continuen
obertes per als passos de superfície i homologació:

- refinament adaptatiu complet i objectiu automàtic de 8.849 m;
- reducció modal LOD i picking semàntic de categories;
- estil vibrant, atmosfera mètrica, ombres de cresta i proves visuals GPU;
- recuperació després de perdre el context WebGL i comparatives finals.
