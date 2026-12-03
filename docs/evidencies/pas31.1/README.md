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
