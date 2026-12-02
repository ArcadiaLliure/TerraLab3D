# Verificació de navegació, relleu i cel

La [verificació conjunta amb SIMBAD](../integracio-navegacio-simbad/README.md) documenta la integració posterior dels dos desenvolupaments. Les captures i mesures d'aquest informe es conserven com a evidència de la versió de navegació original.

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

## Curvatura i malla durant el vol

La prova amb Chromium i WebGL del 23 de novembre de 2026 va sol·licitar la trajectòria del Sol amb les efemèrides SPICE/DE440 des de Torroja del Priorat. Va conservar el dia i les coordenades, va elevar la càmera 6.100 m respecte a l'ancoratge i va tornar a demanar els contactes del limbe superior amb l'horitzó per curvatura.

| Posició | Horitzó per curvatura | Sortida UTC | Posta UTC |
| --- | ---: | ---: | ---: |
| A terra | −0,58° | 06.54.15 | 16.32.26 |
| En vol | −2,39° | 06.43.31 | 16.43.09 |

La mateixa prova va desplaçar la càmera 43 km a l'est i 112 km al nord cap a Organyà, amb l'abast manual de 150 km. El navegador va conservar la malla anterior mentre es preparava la nova. La malla recentrada va dibuixar 54.286 triangles i va incloure triangles vàlids més enllà dels 70 km. Les dues passades van verificar la nova malla als 58 s i als 49 s, respectivament. En la darrera, el navegador va rebre també el bloc de detall local als 57 s. La primera malla va trigar entre 61 i 129 s en el disc dur local. L'abast fixa el radi de mostreig. La disponibilitat de fitxers DEM determina fins on arriba el relleu dibuixat. [Vol a Organyà amb la malla de 150 km](organya-vol-dem-150km.png)

En una zona sense DEM a 0° N i 0° E, amb la càmera a 6.100 m, WebGL va mostrar la separació entre cel i zona sense relleu a −2,32°. Es manté visible el límit que dona la curvatura de la Terra. [Horitzó en una zona sense DEM](curvatura-sense-dem.png)

Una prova de mostreig de 336 punts contra la biblioteca DEM local va donar les mateixes elevacions i la mateixa màscara de cobertura (284 punts vàlids) amb les dues implementacions. La lectura va passar de 33,9 s a 0,21 s en aquestes execucions. El segon mesurament es va fer amb el cau del sistema parcialment calent. Aquesta mesura correspon a la consulta de punts i el temps de càrrega WebGL s'indica a dalt.

## Detall del relleu des de l'aire

La comparació històrica de la malla polar utilitza el DEM local de 5 m, la paleta base del relleu i Torroja del Priorat (41,21134° N, 0,80441° E i 5.808 m d'altura ocular). Les dues passades fan servir la mateixa hora de simulació, 23 de novembre de 2026 a les 13.03.25 UTC, azimut de 108°, altura de vista de −89,3° i abast manual de 150 km.

| Camp visual horitzontal | Malla anterior | Malla actual |
| --- | --- | --- |
| 120° | [Captura](lod-torroja-abans-120.png) | [Captura](lod-torroja-ara-120.png) |
| 34,8° | [Captura](lod-torroja-abans-34.8.png) | [Captura](lod-torroja-ara-34.8.png) |

La malla ampla anterior deixava 210 m entre mostres angulars i 221 m entre anells a uns 6 km del centre. A la nova malla, el pas baixa a 53 m i 78 m respectivament. A 1,5 km, la separació angular baixa de 56 m a 13 m. Amb la càmera elevada, WebGL dibuixa una sola malla. Les valls continuen a través de l'antiga vora circular i es mantenen triangles vàlids més enllà dels 70 km.

La primera etapa de 12 km es va preparar en 2,3 s i va arribar al navegador al cap de 12,4 s des de l'obertura de la pàgina. La malla completa de 150 km va arribar al cap de 111,4 s. Després d'un desplaçament de 120 km cap a Organyà, el navegador va conservar la malla anterior fins que va arribar la nova, al cap de 102,0 s, amb el mateix radi i densitat de mostreig. Els temps corresponen a aquesta passada i depenen del cau i del disc.

## Goto, reubicació i progrés del relleu

Una prova amb Chromium i DEM real a Torroja va activar el Goto amb el menú del terreny i va comprovar l'arribada a menys d'1 m del punt triat. També va completar un trajecte de 3,6 km amb una carena que hauria quedat 66 m per sobre del recorregut directe. La càmera va fer les tres fases del vol i va arribar al destí.

Durant un desplaçament de 5 km es va conservar la malla anterior. El relleu recentrat es va dibuixar al cap de 5,17 s amb la memòria cau de la malla distant preparada. La comparació manté la càmera, el FOV i l'hora de simulació. [Càrrega en curs](malla-en-curs.png) · [Relleu recentrat](malla-recentrada.png)

Amb un radi de 150 km, els triangles DEM cobrien el 33,2% de la superfície inicial. La barra de la malla va registrar les etapes de càrrega i va acabar amb l'estat de cobertura parcial. El progrés del perfil d'horitzó es mostrava per separat. [Indicador de cobertura](malla-cobertura-dem.png)

La prova va prémer **Reubicar** durant una càrrega activa. Es va confirmar la nova ubicació (41,21746° N i 0,81820° E) en 0,30 s i la càmera va tornar a l'origen. També es va repetir l'acció amb les mateixes coordenades després de moure la càmera i es va verificar el retorn a l'origen. [Reubicació confirmada](reubicar-mentre-es-carrega.png)

## Terreny per tessel·les i vol continu

La prova amb Chromium i el DEM de Torroja va moure la càmera més de 60 m de costat i uns 604 m endavant amb acceleració. En prémer **F**, va esperar el relleu fi i va aterrar a les mateixes coordenades locals, 62,24 m a l'est i 604,51 m al nord, a 1,7 m de la superfície. [Aterratge](aterratge-mateixa-posicio.png)

El Goto del menú contextual va arribar a menys d'1 m del punt seleccionat. Les proves unitàries complementàries comproven que un vol en curs travessa un buit de dades i que el Goto recalcula la ruta si apareix una carena en una tessel·la nova.

Després de moure la posició a 5,1 km de l'origen i elevar la càmera fins a uns 5.778 m sobre el nivell del mar, la malla va dibuixar 160 tessel·les a set escales. La prova va comptar 136 claus reutilitzades i 132 noves al cau, amb un sol enviament per clau durant el recorregut. Les tessel·les més detallades d'aquesta vista tenien 20 m de pas. L'abast era de 150 km, amb una cobertura del 34,6% a la nova posició. La primera geometria va arribar al cap de 49,6 s des de l'obertura de la pàgina en aquesta passada. [Vista en vol](lod-vol-tessel-les.png)

## Reproducció

Engegueu `python tools/run_terralab3d.py` o `python -m terralab3d` amb el paquet vinculat a l'arbre de treball correcte. Poseu l'URL de l'aplicació a `TERRALAB_NAV_TEST_URL` i executeu `node frontend/src/tests/navigation_sky.browser.mjs`. Per desar les captures, indiqueu el directori amb `TERRALAB_NAV_EVIDENCE_DIR`. Podeu indicar `TERRALAB_EXPECT_REVISION` per comprovar el commit del servidor al títol de la pestanya. Per reproduir la selecció d'IC640, poseu `TERRALAB_NAV_OBJECT=IC640` i `TERRALAB_NAV_NIGHT=2026-11-23T00:59:22.000Z`.

Per comprovar les descàrregues reals des del gestor de recursos, engegueu una instància amb `TERRALAB_DATA_ROOT` i `TERRALAB_STATE_ROOT` que apuntin a directoris de prova buits. Executeu el mateix script amb `TERRALAB_VERIFY_GAIA_INSTALL=1` i l'URL d'aquesta instància.

Per repetir la comparació de cel, poseu l'URL de l'aplicació amb les dades de referència a `TERRALAB_VIIRS_TEST_URL` i executeu `node frontend/src/tests/viirs_contrast.browser.mjs`. Podeu indicar `TERRALAB_VIIRS_EVIDENCE_DIR` per desar les captures i les mesures.

Per repetir el vol amb curvatura, engegueu el servidor amb la biblioteca local DEM i SPICE/DE440 i l'abast manual de 150 km. Poseu l'URL del servidor a `TERRALAB_FLIGHT_TEST_URL` i executeu `node frontend/src/tests/flight_horizon.browser.mjs`. Indiqueu el directori de captures amb `TERRALAB_FLIGHT_EVIDENCE_DIR`. La prova reubica l'observador, de manera que convé executar-la en una instància de prova.

Per repetir el vol amb tessel·les, l'acceleració, l'aterratge i el Goto, feu servir les mateixes variables amb `node frontend/src/tests/terrain_tiles.browser.mjs`. La comparació històrica de la malla polar fa servir `node frontend/src/tests/terrain_lod.browser.mjs` en una instància amb aquella versió del motor.

Per repetir el Goto, el recentrat i el botó **Reubicar**, feu servir `node frontend/src/tests/terrain_navigation.browser.mjs` amb les mateixes variables en una instància de prova acabada d'engegar a Torroja.
