# Lluna: detall a ull nu i exposició en mode foto

> Evidència històrica pel que fa a la presentació del disc a ull nu. El [revelat lunar vigent](validacio-revelat-disc-lunar.md) conserva els canvis del cel i dels estels, però elimina el guany específic del disc visual.

## Diagnòstic i canvi

A ull nu el mapa LROC ja aportava detall, però l’espatlla exponencial de presentació comprimia les terres clares de la Lluna contra el blanc. La substituïm per una espatlla racional de pendent continu, amb punt d’entrada com a màxim al gris mitjà lineal de la pantalla SDR. Manté el guany comú del disc de Ward, una sola extinció i les proporcions cromàtiques. No afegeix un filtre sobre la textura ni modifica el limbe, l’ombra dels eclipsis, el fons, l’aurèola o el contrast estel·lar.

La Lluna al mode foto entrava al revelat amb el seu color visual, no amb el senyal del detector; per això les preses curtes no es distingien d’un canvi d’exposició equivalent. Ara el mode foto nocturn V3 utilitza la radiància lunar estimada en V, els segons d’arc quadrats per píxel, la resposta del detector i el nivell del fons vigent. Es desfà l’atenuació de referència ja inclosa al zero fotomètric i s’aplica l’extinció RGB de la Lluna una vegada. El senyal lunar se satura per subpresa abans de l’apilat per mitjana i el revelat; multiplicar el nombre de preses no recupera informació perduda. La mida d’un píxel del detector no depèn del zoom de pantalla.

Aquesta millora s’aplica a la fotografia nocturna amb el detector de referència i magnitud/fase vàlides; el crepuscle, el dia, les fases fora del rang fotomètric útil i el telescopi visual mantenen la representació anterior. No és un calibratge d’un model de càmera concret, ni una simulació de la PSF, difracció o flaix òptic del disc. No canvien els planetes, les etiquetes o marcadors ni el revelat general del camp estel·lar.

## Prova WebGL

Materials reals de l’aplicació, mapa LROC, geometria repetible i mateixa exposició de pantalla, configuració nominal de fase 26°. En la finestra central del disc a 80° d’altura, el rang entre percentils verds sRGB 10 i 90 passa de **7** (227–234) a **17** (207–224); el percentil 90 baixa sense retallar artificialment les terres clares. [Abans](detall-altes-llums-abans.png) · [Després](detall-altes-llums-despres.png).

En foto, amb la Lluna a 38,46° i magnitud −12,04, el mateix model de detector del backend dona:

| Presa de referència | Percentils verds 10/50/90 després | Fracció central ≥ 254/255 |
| --- | --- | --- |
| 0,01 s · ISO 100 · f/11 · sense revelat automàtic | 78 / 91 / 98 | 0% |
| 0,02 s · ISO 100 · f/11 · sense revelat automàtic | 109 / 126 / 135 | 0% |
| 90 × 0,01 s · ISO 100 · f/11 · sense revelat automàtic | 78 / 91 / 98 | 0% |
| 30 s · ISO 6200 · f/1,8 · sense revelat automàtic | 254 / 255 / 255 | 100% |
| 90 × 30 s · ISO 6200 · f/1,8 · revelat automàtic | 255 / 255 / 255 | 100% |

Abans, 0,01 i 0,02 s produïen la mateixa mediana de 168/255; a l’apilat llarg el disc encara tenia una mediana de 167/255. [Presa curta](foto-lunar-presa-curta.png) · [Apilat saturat](foto-lunar-apilat-saturat.png). Els percentils són de pantalla, no mesures de sensor. La [guia de fotografia lunar de la NASA](https://science.nasa.gov/moon/photography-guide/) proposa f/11, ISO 100 i aproximadament 1/100 s com a punt de partida per al disc ple; aquestes xifres s’ajusten a la fase i l’altura, i no són un valor que l’aplicació imposi.

## Reproducció amb l’aplicació

Escena de la captura: 26/11/2026 a les 22:04:52 UTC al Priorat, SPICE DE440s i LRO/LOLA, amb la Lluna a 38,458° (−12,044 mag), camp visual de 4,27° i el mode càmera APS-C a 550,55 mm. Sense canviar la pose ni l’instant, el canal verd de la mostra central (24 × 24) dona percentils 90/106/113 a 0,02 s, ISO 100 i f/11. Amb 90 × 30 s, ISO 6200, f/1,8 i revelat automàtic, la mateixa mostra dona 255/255/255. [Presa curta a TerraLab3D](escena-foto-lluna-curta.webp) · [Apilat de cel profund a TerraLab3D](escena-foto-lluna-apilat.webp). La prova usa Copernicus GLO-30, no el DEM local de la captura, i no disposa del mateix catàleg estel·lar.

Reproducció des de l’arrel: `PYTHONPATH=backend/src python tools/lunar_camera_reference.py > /tmp/terralab-camera.json`. Executar [la prova WebGL](../../../frontend/src/tests/lunar_disc_atmosphere.browser.mjs) amb `TERRALAB_LUNAR_CAMERA_FIXTURES` apuntant al JSON, `CHROME_BIN` i `TERRALAB_LUNAR_ALBEDO`. La [prova del mode càmera](../../../frontend/src/tests/lunar_exposure.browser.mjs) fa el canvi real d’exposició amb el servidor, efemèrides i el mapa instal·lat. La biblioteca local original de l’usuari no és necessària per validar una presa de disc curt; sense la mateixa biblioteca i el mateix DEM no es certifica la reproducció completa del seu camp.
