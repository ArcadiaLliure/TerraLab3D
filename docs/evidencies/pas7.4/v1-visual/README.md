# Verificació del cel nocturn amb VIIRS v1

Acta històrica de la interpolació de dos ancoratges. L'ajust zenital vigent i la prova de navegador actual consten a la [verificació XOCL 2024](../xocl-2024/README.md).

Captures del framebuffer real de TerraLab3D en Chrome amb la biblioteca VIIRS OpenGeoHub 2024 i Gaia instal·lats. Hora de simulació 2024-12-01 23:00 UTC, azimut 180°, altura 54°, FOV horitzontal 85°, gir 0°, observació a ull nu. El Sol estava per sota de −67° i la Lluna per sota de −68° als dos llocs. Coeficient d'extinció 0,25 mag/massa d'aire. El shader tenia actiu l'horitzó DEM `REAL`, amb la mateixa configuració de 25 km i mostreig d'1°. La captura del cel és de 1138 × 770 píxels.

| Emplaçament | Bortle equivalent | Magnitud límit zenital aplicada | Components estel·lars | Intensitat diferencial |
|---|---:|---:|---:|---:|
| [Barcelona](automatic-barcelona.png) | 8,5 | 3,85 V | 683 | 1.024.021 |
| [Amitges](automatic-amitges.png) | 3,0 | 6,60 V | 1.836 | 1.786.095 |

![Barcelona amb VIIRS automàtic](automatic-barcelona.png)

![Amitges amb VIIRS automàtic](automatic-amitges.png)

## Comparació manual a Amitges

| Bortle manual | Magnitud límit aplicada | Components estel·lars | Intensitat diferencial |
|---|---:|---:|---:|
| [1](manual-bortle-1.png) | 7,60 | 3.839 | 2.036.071 |
| [4](manual-bortle-4.png) | 6,10 | 1.661 | 1.747.401 |
| [7](manual-bortle-7.png) | 4,60 | 970 | 1.400.559 |
| [9](manual-bortle-9.png) | 3,60 | 584 | 838.473 |

La prova espera que la transformació celeste arribi a la darrera matriu rebuda. Llegeix dos fotogrames consecutius amb la càmera fixa, amb les estrelles actives i amagades. Considera píxels on la diferència positiva màxima dels canals RGB és com a mínim 12 sobre 255. N'agrupa els components de vuit veïns i en suma les diferències d'intensitat. Aquest recompte és un indicador de punts perceptibles a la imatge. Components veïns poden correspondre a una estrella i estrelles pròximes poden compartir component.

La prova comprova els uniforms reals de magnitud límit, banda V, extinció i horitzó. També comprova que el recurs Gaia general es manté retingut, que fora de cobertura desapareix el valor estimat i que els controls de magnitud manual i desactivació són operatius. El DTO automàtic de la prova ocupa 347 bytes. Es poden consultar les [mesures WebGL originals](mesures-webgl.json) i la [subfita 7.4](../../../tasques/completat/estimacio-viirs-contrast-estel-lar.md).

![Panell de contaminació lumínica amb els valors i la qualificació heurística](panell-viirs-amitges.png)

## Reproducció

Engegueu `python tools/run_terralab3d.py` en un terminal des de l'arrel de la branca amb les dades VIIRS i Gaia preparades i un DEM que cobreixi els emplaçaments. Executeu la prova en un altre terminal amb l'URL que s'ha obert al navegador. Si el port habitual està ocupat, l'aplicació n'assigna un de lliure.

```powershell
$env:TERRALAB_VIIRS_TEST_URL = "http://127.0.0.1:14398"
$env:TERRALAB_VIIRS_EVIDENCE_DIR = Join-Path (Get-Location).Path ".runtime-viirs-captures"
node frontend/src/tests/viirs_contrast.browser.mjs
```

L'assaig configura l'hora, la càmera i els controls de la comparació. Han passat 285 proves de backend, totes les suites de frontend, la compilació i el validador d'esquelet. La comprovació global de tipus i el validador documental conserven les incidències anteriors a la v1. Els valors Bortle i magnitud són heurístics. La mesura WebGL valida el resultat de simulació.

## Verificació de l'arrencada a Windows

`python -m terralab3d` resolia el paquet de `main` per la instal·lació editable i el navegador rebia un frontal amb el missatge «Font Automàtica: unavailable». La configuració anterior també permetia a dues instàncies escoltar al mateix port a Windows. S'ha reproduït el conflicte amb la versió antiga i verificat que el llançador i l'assignació de port corregits serveixen el frontal de la branca amb `main` encara en execució. La instància oberta amb la configuració habitual ha retornat Bortle 5,9 i límit de 5,14 V a 41,212403° N, 0,807272° E amb VIIRS 2024. La prova en Chrome passa pels controls del mode automàtic i de reubicació i torna a reproduir les mesures WebGL de les taules. Han passat 286 proves de backend, inclosa la regressió de ports.

![Panell automàtic a les coordenades de la incidència](panell-viirs-coordenades-captura.png)
