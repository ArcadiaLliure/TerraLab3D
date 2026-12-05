# Validació del kit de marca i de les captures

[Pas 1.1](../../tasques/completat/pas1.1-identitat-visual-captures.md) · [Originals](../../../assets/brand/README.md)

Prova d’arrencada oficial amb el backend Python local, Chromium i el renderitzat WebGL. No requereix catàlegs astronòmics pesants ni serveis remots.

- `PYTHONPATH=backend/src python -m pytest -q backend/tests/test_bundler_freshness.py`: tres proves, inclosa la còpia exacta de la selecció pública.
- `npm run build` i `npm test` a `frontend/`: paquet i proves de regressió.
- `TERRALAB_BROWSER_URL=<URL local> node frontend/src/tests/brand.browser.mjs`: favicon servit, mides de les icones del manifest, diàleg operable amb teclat i viewport de 390 px, descàrregues PNG de mida idèntica amb i sense logotip i comprovació dels píxels blancs de la marca.

![Finestra Quant a TerraLab3D](finestra-quant-a.webp)

Es comprova el manifest i els recursos d’icona, no la instal·lació a cada plataforma ni un mode fora de línia.
