# Pas 31.1 · Consulta espacial i franges confirmades

Entorn: Linux, Python 3.12, base `main` `f08baa4`. S'ha executat el punt d'entrada d'aplicació `DeepSkyCoordinator.query_visibility`, amb l'adaptador de catàleg real i el motor del pas 22.1. No hi ha cap canvi al panell d'usuari.

## Font i reproducció

S'ha usat el [CSV OpenNGC fixat al registre de recursos](https://raw.githubusercontent.com/mattiaverga/OpenNGC/da90466031b0372c896588b85be6016c617e205b/database_files/NGC.csv), amb SHA-256 `be150bdaa1997dacbcb39f303074403edec7a953b589b36d5f1c4522c0cc6fae`. No es redistribueix el CSV. Instal·la'l com a `data/sky/managed/NGC.csv` sota `TERRALAB_DATA_ROOT`.

```bash
python tools/mesura_visibilitat_pas31_1.py
python tools/mesura_visibilitat_pas31_1.py --sintetic 500000
python -m pytest -q backend/tests/test_fixed_sky_visibility_step31_1.py
```

- [OpenNGC real](mesura-openngc.json): 13.309 registres indexats. El nord-oest retorna 263 objectes amb les mateixes franges que l'exhaustiva; passa de 13.309 a 557 candidats i de 821 a 301 trajectòries. El cel complet confirma els mateixos 5.584 objectes i franges, amb 6.494 trajectòries en comptes de 13.309.
- [500.000 posicions sintètiques](mesura-sintetica.json): construcció de l'índex, temps de preselecció i memòria màxima del procés. No representa 500.000 trajectòries refinades.
- La mesura real utilitza 4 mostres de base per trajectòria, refinament existent i horitzó astronòmic. Els temps no són un SLA. Les proves independents inclouen una entrada breu al mig de l'interval, costures, pols, cota elevada i la discontinuïtat del zenit.

## Límit

La paritat amb l'exhaustiva està verificada per als dos escenaris mesurats, no per a tots els perfils i intervals. Resta fer la mesura de cobertura i rendiment amb un DEM real representatiu. La consulta és determinista per posició i cota fixes; no hi ha seguiment continu del moviment.

## Contrast amb un DEM real del Montsant (2026-12-05)

Prova d'aplicació sobre `main` a [`25a14cc`](https://github.com/ArcadiaLliure/TerraLab3D/commit/25a14cceeadb5b8a69253626053fccc310987bb1), amb l'OpenNGC fixat més amunt i [la tessel·la Terrarium 9/257/191](https://s3.amazonaws.com/elevation-tiles-prod/terrarium/9/257/191.png) (SHA-256 `c470c6b30fae7a0d1b16e8e25a9e79dc64e225263aea424b3bef9801671144fe`). No es redistribueixen les dades. És un DEM públic de resolució regional, no el DEM local de màxima resolució ni una validació instrumental.

- Observador a 41,22° N i 0,81° E; cota del DEM de 292,689 m; alçada addicional de 0 i 250 m, més 1,7 m d'ull a cada cas. Perfil real de 15 km, passos d'1°, mostres vàlides en tots els azimuts. Quatre mostres de base per trajectòria, més el refinament del motor.
- Les quatre combinacions (nord-oest, cel complet, dues cotes) donen **exactament els mateixos objectes i franges** amb índex o exhaustiva. El nord-oest a cota de terra dona 209 objectes amb relleu i 268 amb horitzó astronòmic. La versió indexada confirma 306 trajectòries en comptes de 827 i, en aquesta execució, triga 75,8 ms enfront de 255,0 ms.
- [Resultats complets: candidats, trajectòries, temps i pic d'RSS](mesura-dem-montsant.json). «Fred» i «calent» designen la primera consulta i la repetició amb cada instància del motor, no la memòria cau de disc. RSS és el pic acumulat del procés, no memòria incremental per consulta.
- Aquesta prova acredita la consulta espacial. La selecció interactiva del [pas 22.1](../../tasques/completat/pas22.1-motor-visibilitat.md) conserva un criteri propi i separat.

### Reproducció

Desa el PNG original amb el nom `terrarium-9-257-191.png`. Amb les dependències Python del repositori i `TERRALAB_DATA_ROOT` apuntant a una biblioteca de prova amb OpenNGC:

```bash
python - <<'PY'
import math, os
from pathlib import Path
import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_origin

dst = Path(os.environ["TERRALAB_DATA_ROOT"]) / "data/earth/elevation/terrarium-montsant.tif"
dst.parent.mkdir(parents=True, exist_ok=True)
rgb = np.asarray(Image.open("terrarium-9-257-191.png").convert("RGB"), dtype="float32")
height = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
world = math.pi * 6378137
span = 2 * world / 512
transform = from_origin(-world + 257 * span, world - 191 * span, span / 256, span / 256)
with rasterio.open(dst, "w", driver="GTiff", width=256, height=256, count=1,
                   dtype="float32", crs="EPSG:3857", transform=transform) as dataset:
    dataset.write(height, 1)
PY
PYTHONPATH=backend/src:tools python docs/evidencies/pas31.1/comparativa-dem.py
```
