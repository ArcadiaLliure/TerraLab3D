# Disc lunar sense retoc a ull nu i revelat d’una sèrie lunar

## Comportament vigent

- **A ull nu** s’ha retirat tot el guany i la corba de brillantor específics del disc. Es veu la textura amb l’ombrejat de fase i la transmissió atmosfèrica que li correspon, composta amb la radiància del cel. El resplendor lunar, el color del cel, la pèrdua de contrast estel·lar i les oclusions es mantenen. No s’ha modificat el telescopi visual ni cap planeta.
- **En mode foto nocturn V3**, amb revelat automàtic i una Lluna resolta, es tracta el contrast del seu disc per separat de l’estirament del cel profund. S’utilitza el senyal lunar mitjà estimat a la cara il·luminada com a referència de revelat, no per canviar l’exposició de les captures. Es reforça el detall local que sobresurt del soroll modelitzat de l’apilat i es comprimeixen les llums producte del revelat, no les del sensor. La mateixa corba s’aplica fins al límit angular del disc dins del marc, sense afectar el cel; només es redueix el realç local abans del limbe perquè el filtre no mescli mostres del disc i del cel. En absència de prou resolució, durant un eclipsi o si el relleu talla el disc, es conserva el revelat general. Amb l’opció apagada, la captura conserva el comportament del detector anterior.
- El càlcul V3 conserva la saturació de cada subpresa: apilar o revelar no torna cap cràter que estigui saturat. La previsualització no selecciona fotogrames amb millor turbulència ni simula una desconvulució instrumental. No inventa els colors d'una foto mineral. El [flux lunar de Siril](https://siril.readthedocs.io/en/stable/processing/deconvolution.html) és una referència per separar apilat i realç posterior, no el programari executat.

## Proves reproduïbles

La [matriu i prova WebGL](../../../frontend/src/tests/lunar_disc_atmosphere.browser.mjs) preserva les proves d’extinció, eclipsi, fons i oclusió estel·lar, i comprova que la magnitud catalogada a igual geometria ja no afegeix un guany visual al disc. Amb [les dades del detector V3](../../../tools/lunar_camera_reference.py), la sèrie de 80 × 0,0125 s, ISO 100 i f/22 manté el disc sense retall; el rang central de llum augmenta quan s’activa el revelat. Una subpresa llarga saturada es manté saturada amb apilat i revelat.

La [prova del mode càmera](../../../frontend/src/tests/lunar_exposure.browser.mjs) reprodueix els escenaris del Priorat: 26/11/2026 a les 02:10:24 UTC (ull nu, camp de 1,81°) i a les 02:12:32 UTC (foto, camp visual 5,17°, APS-C a 550,55 mm, ISO 100, f/22 i 1/80 s per subpresa), amb SPICE i LRO/LOLA instal·lats. La sèrie és de 80 preses amb seguiment; es compara amb i sense revelat. No es disposa del mateix catàleg ni del DEM local original de l’usuari; la prova no homologa el fons estel·lar d’aquelles captures.

## Resultats de l’escena

La Lluna és a 71,37° en mode foto. A igual sèrie, el rang central verd 10–90 és **40–55** sense revelat i **127–171** amb el revelat lunar, amb 0% del retall en la mostra (24 × 24 píxels). A la captura anterior amb revelat general, la mostra comparable en WebP és aproximadament **138–156**. A ull nu, la mediana verda de la mateixa regió passa aproximadament de **219** a **154** en tornar a la superfície sense guany. Són valors de pantalla de 8 bits per fer comparables les captures, no mesures fotomètriques.

- Ull nu: [amb el guany anterior](ull-nu-amb-guany-antic.webp) · [disc sense retoc](ull-nu-sense-retoc.webp).
- Foto, mateix apilat: [sense revelat](foto-80-senyal-sense-revelat.webp) · [revelat general anterior](foto-80-revelat-general.webp) · [revelat lunar](foto-80-revelat-lunar.webp).
- S’han executat el test de l’aplicació amb `TERRALAB_LUNAR_DEVELOP_EXACT=1`, la matriu (216 configuracions), la prova WebGL del contrast estel·lar i de l’oclusió i la bateria del frontend.

## Regressió del contorn clar en mode foto

La [prova WebGL del limbe](../../../frontend/src/tests/lunar_develop_limb.browser.mjs) injecta al revelat un disc de senyal uniforme de 100 píxels de radi. A 30, 85, 90, 95, 98 i 99 píxels del centre, el canal verd de 8 bits passava de **129, 129, 140, 162, 162, 162** amb la mescla de corbes a **129, 129, 129, 129, 129, 129** amb la mateixa corba fins a la vora. El senyal del cel exterior, una font puntual de control i el píxel saturat no canvien. Amb el revelat desactivat, el disc i el fons tampoc no canvien.

És una prova controlada del shader de revelat, no una reproducció de la captura del 26/11/2026 a les 02:00:35 UTC (camp visual d'1,12°, ISO 100, f/2,8 i 1/800 s).
