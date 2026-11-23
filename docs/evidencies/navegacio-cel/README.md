# Verificació de navegació, relleu i cel

Proves amb el navegador Chromium i el renderitzador WebGL de TerraLab3D. Les proves de terreny i cel fan servir les biblioteques Gaia, VIIRS 2024, OpenNGC i DEM de la instal·lació.

## Navegació i canvi de nit a dia

Amb l'observador a Torroja del Priorat i el rellotge aturat a l'1 de desembre de 2024 a les 23.00 UTC, el panell automàtic indica Bortle 4. Mart és a la vista per sobre del DEM. Un clic sobre M31 obre la selecció amb el nom de l'objecte. [Captura de la selecció de M31](seleccio-m31.png)

La prova puja la càmera a una cota de 6.100 m respecte a l'ancoratge i canvia l'hora a les 12.00 UTC simulant l'arrossegament de la línia temporal. En aquesta prova amb radi DEM de 25 km, l'elevació del perfil a l'azimut 43° passa de 12,47° a −13,41°. WebGL mostra simultàniament la malla principal i el detall de 3,2 km centrat a la nova posició. El píxel mostrejat al terreny il·luminat té RGB 54/66/53. En prosseguir fins a l'estació XOCL de Lleida, el mode automàtic s'actualitza a Bortle 7. [Captura del relleu diürn des de 6.100 m](vol-diurn-dem.png)

Després del vol, la prova torna a introduir 41,61578° N i 0,62363° E al panell i prem «Reubicar». El nou ancoratge posa a zero el desplaçament horitzontal de la càmera. La posició del HUD coincideix amb les coordenades introduïdes. En passar de classe manual a automàtic, el panell mostra Bortle 7, SQM 18,6 i OpenGeoHub VIIRS 2024. [Captura de Lleida](lleida-viirs-automatic.png)

La mateixa prova a les 00.59 UTC del 23 de novembre de 2026 selecciona IC640, l'objecte de la incidència, i comprova que l'etiqueta de seguiment mostra «IC640». [Captura d'IC640](seleccio-ic640.png)

## Descàrrega i procedència de Gaia

En una biblioteca de prova buida el cel indica «Catàleg de reserva». L'adquisició TAP de l'ESA de les fonts amb G < 8 va escriure 62.723 files a la tesela general de tot el cel. Quan el recurs es va activar, el panell va passar a Gaia i la capa de reserva es va ocultar sense recarregar la pàgina. El mecanisme reutilitza un Gaia local llegible i conserva les teseles profundes ja registrades.

El mateix gestor va descarregar i verificar el fitxer IAU-CSN del WGSN de l'edició 2022-04-04. El cercador ja s'havia usat abans d'instal·lar-lo. Després d'instal·lar-lo en aquella mateixa sessió, va trobar Caph amb les seves coordenades i la font `sky.stars.iau_csn`. L'índex conté 339 estrelles en banda V amb magnitud ≤ 6,5. [Captura dels dos catàlegs instal·lats](gestor-iau-csn.png)

## Contrast nocturn automàtic i manual

El model SQM de la campanya XOCL es manté. En automàtic, la intensitat de la Via Làctia interpola entre 5,1 i 6,8 mag V amb una corba suau basada en el límit zenital. La resposta de pantalla de cada estrella té el punt mig a 4,5 mag. Això dona més presència als punts que ja són per damunt del seu llindar de visibilitat.

Mateixa hora (1 de desembre de 2024 a les 23.00 UTC), orientació (azimut 180°, altura 54°), FOV horitzontal de 85° i extinció de 0,25 mag per massa d'aire. El recompte mesura els components connectats on les estrelles afegeixen almenys 12 nivells RGB al fotograma. El fons és la mediana RGB amb la capa estel·lar oculta.

| Mode i lloc | Bortle | Punts perceptibles | Fons RGB |
|---|---:|---:|---:|
| [Automàtic a Barcelona](contrast/automatic-barcelona.png) | 9 | 19 | 41 / 41 / 41 |
| [Automàtic a Torroja del Priorat](contrast/automatic-torroja.png) | 4 | 446 | 20 / 19 / 19 |
| [Automàtic a Amitges](contrast/automatic-amitges.png) | 3 | 592 | 8 / 8 / 7 |
| [Manual a Amitges](contrast/manual-bortle-1.png) | 1 | 1.204 | 5 / 4 / 4 |
| [Manual a Amitges](contrast/manual-bortle-4.png) | 4 | 558 | 22 / 22 / 22 |
| [Manual a Amitges](contrast/manual-bortle-7.png) | 7 | 127 | 39 / 39 / 39 |
| [Manual a Amitges](contrast/manual-bortle-9.png) | 9 | 31 | 43 / 43 / 43 |

[Mesures WebGL](contrast/mesures-webgl.json) · [Panell de Torroja](contrast/panell-viirs-torroja.png)

## Reproducció

Engegueu `python tools/run_terralab3d.py` o `python -m terralab3d` amb el paquet vinculat a l'arbre de treball correcte. Poseu l'URL de l'aplicació a `TERRALAB_NAV_TEST_URL` i executeu `node frontend/src/tests/navigation_sky.browser.mjs`. Per desar les captures, indiqueu el directori amb `TERRALAB_NAV_EVIDENCE_DIR`. Podeu indicar `TERRALAB_EXPECT_REVISION` per comprovar el commit del servidor al títol de la pestanya. Per reproduir la selecció d'IC640, poseu `TERRALAB_NAV_OBJECT=IC640` i `TERRALAB_NAV_NIGHT=2026-11-23T00:59:22.000Z`.

Per comprovar les descàrregues reals des del gestor de recursos, engegueu una instància amb `TERRALAB_DATA_ROOT` i `TERRALAB_STATE_ROOT` que apuntin a directoris de prova buits. Executeu el mateix script amb `TERRALAB_VERIFY_GAIA_INSTALL=1` i l'URL d'aquesta instància.

Per repetir la comparació de cel, poseu l'URL de l'aplicació amb les dades de referència a `TERRALAB_VIIRS_TEST_URL` i executeu `node frontend/src/tests/viirs_contrast.browser.mjs`. Podeu indicar `TERRALAB_VIIRS_EVIDENCE_DIR` per desar les captures i les mesures.
