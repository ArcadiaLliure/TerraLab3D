# Brillantor zenital i contrast amb la XOCL 2024

## Mostra, estimador i abast

L'ajust usa les onze medianes nocturnes en absència de Lluna de la taula 2 de la [campanya XOCL 2024](https://mediambient.gencat.cat/web/.content/home/ambits_dactuacio/atmosfera/contaminacio_luminica/Avaluacio_de_la_qualitat_del_cel_de_nit/campanya-2024.pdf). El títol de la taula diu «2023» i la columna d'estacions i el cos de l'informe indiquen 2024. Les coordenades procedeixen de la taula 1 de la [campanya 2023](https://mediambient.gencat.cat/web/.content/home/ambits_dactuacio/atmosfera/contaminacio_luminica/Avaluacio_de_la_qualitat_del_cel_de_nit/campanya-2023.pdf). Són registres SQM-LE sense Lluna, amb variabilitat meteorològica i una banda instrumental pròpia. S'ha assignat el mateix pes a cada estació. La consulta de Torroja s'ha reservat per contrastar amb el valor modelat que mostra Light Pollution Map al punt indicat per l'usuari. La finestra de la captura indica 2020.

L'índex `S` suma la radiància positiva descodificada del producte [OpenGeoHub VIIRS 2024](https://zenodo.org/records/17294744) multiplicada per l'àrea geodèsica i el pes `(1−(d/R)²)²/(1+(d/s)²)` per a `d < R`. El TIFF usat té SHA-256 `e6edde68952052f8c53050e2ce7082bab08ddd0e15a696f999215e2d57194c53`. L'índex conserva les unitats relatives del producte per m².

El model `viirs-zenith-power-v2` estima el quocient `r = L_artificial/L_natural = 96.53931729293137·(S/10¹⁰)^0.8790533722566546`. Es fixa `L_natural` en l'equivalent lineal de 22 mag/arcsec² (171,17 µcd/m² amb la convenció del mapa). En sumar luminàncies, `L_total = L_natural·(1+r)`, i, en magnituds, `SQM_est = 22 − 2,5·log10(1+r)`. L'ajust minimitza la suma de quadrats de les diferències en SQM, amb amplitud i exponent positius. El fons natural constant és una hipòtesi de l'ajust. [Convenció de luminància i SQM de Light Pollution Map](https://www.lightpollutionmap.info/help.html#faq)

El suport empíric inicial queda delimitat per l'envolupant convexa de les estacions catalanes de la mostra i el rang d'índex observat entre 7,85·10⁶ i 6,52·10⁹. A fora, el mateix model continua donant una estimació si hi ha dades, amb l'avís de confiança baixa. Els errors de validació caracteritzen la mostra i no són intervals d'incertesa locals. La validació científica en altres regions, l'efecte espectral, l'estat atmosfèric i el fons natural variable queden pendents.

## Sensibilitat i validació

S'han assajat 104 configuracions, de les quals 96 tenien cobertura suficient a les onze estacions. Factors 1/32/128/512, radis 8–180 km segons factor i escales 0,75–60 km. S'ha triat el nucli pel mínim RMSE deixant blocs geogràfics fora. Els dos Montsec, els dos refugis pirinencs i Barcelona/Sabadell s'exclouen per parelles. Les altres estacions tenen bloc propi. En cada iteració es reajusten els dos paràmetres sobre les estacions restants.

| Factor | Radi (km) | Escala (km) | RMSE per estació exclosa | RMSE per bloc exclòs |
|---:|---:|---:|---:|---:|
| **1** | **32** | **0,75** | **0,236** | **0,222** |
| 1 | 25 | 0,75 | 0,258 | 0,242 |
| 1 | 32 | 1,00 | 0,259 | 0,252 |
| 1 | 25 | 1,50 | 0,303 | 0,294 |
| 32 | 60 | 4,00 | 0,688 | 0,741 |
| 128 | 120 | 30,00 | 1,257 | 1,462 |
| 512 | 180 | 0,75 | 1,207 | 1,378 |
| 32 (nucli v1) | 180 | 30,00 | 1,153 | 1,336 |

Unitat d'error: mag/arcsec². Ajust final: RMSE 0,176 i MAE 0,144. Validació per estació exclosa: MAE 0,190 i biaix +0,011. Validació per bloc del nucli escollit: MAE 0,174 i biaix +0,004. En la validació imbricada, que torna a escollir el nucli en cada plec exterior, **RMSE 0,378, MAE 0,253 i biaix +0,082**. Aquest darrer error inclou la variabilitat de la selecció: set dels vuit plecs han escollit el mateix nucli, i el plec sense Montseny n'ha escollit un de suport 8 km. Els límits de la graella i la proximitat entre estacions acoten la inferència.

| Lloc | Índex S | SQM estimat | Referència SQM | Error final | Error amb bloc exclòs | Bortle eq. | NELM V |
|---|---:|---:|---:|---:|---:|---:|---:|
| Torroja del Priorat | 7,022·10⁷ | 21,13 | 21,29 modelat (LPM) | −0,16 | — | 4 | 6,19 |
| Observatori del Montsec | 7,852·10⁶ | 21,82 | 21,77 observat (XOCL) | +0,05 | +0,06 | 3 | 6,54 |
| Parc Astronòmic del Montsec | 1,198·10⁷ | 21,75 | 21,63 observat (XOCL) | +0,12 | +0,13 | 3 | 6,51 |
| Amitges | 7,854·10⁶ | 21,82 | 21,75 observat (XOCL) | +0,07 | +0,08 | 3 | 6,54 |
| Comes de Rubió | 1,671·10⁷ | 21,67 | 21,63 observat (XOCL) | +0,04 | +0,06 | 4 | 6,47 |
| Saldes | 4,537·10⁷ | 21,34 | 21,32 observat (XOCL) | +0,02 | +0,02 | 4 | 6,30 |
| Montseny | 9,066·10⁷ | 20,99 | 20,86 observat (XOCL) | +0,13 | +0,17 | 4 | 6,11 |
| Cap de Creus | 2,552·10⁸ | 20,29 | 20,63 observat (XOCL) | −0,34 | −0,43 | 5 | 5,68 |
| Observatori de l'Ebre | 4,867·10⁸ | 19,77 | 19,94 observat (XOCL) | −0,17 | −0,20 | 5 | 5,34 |
| Lleida | 1,660·10⁹ | 18,70 | 18,38 observat (XOCL) | +0,32 | +0,40 | 7 | 4,54 |
| Sabadell | 2,779·10⁹ | 18,23 | 18,07 observat (XOCL) | +0,16 | +0,07 | 8 | 4,16 |
| Barcelona (UB) | 6,519·10⁹ | 17,43 | 17,61 observat (XOCL) | −0,18 | −0,31 | 9 | 3,48 |

Error = estimació menys referència. Un error negatiu significa que l'estimació és més brillant. Els decimals de la taula permeten reproduir residus. El panell arrodoneix SQM i magnitud a una decimal i publica Bortle enter.

## Derivació visual

Bortle usa els llindars vigents del projecte en SQM, de classe 1 a 8: 21,99 / 21,89 / 21,69 / 20,49 / 19,50 / 18,94 / 18,38 / 17,80. El tram més brillant és classe 9. Són llindars d'equivalència. L'escala observacional de Bortle també considera la Via Làctia, la llum zodiacal i els objectes difusos. [Escala de John Bortle](https://skyandtelescope.org/astronomy-resources/light-pollution-and-astronomy-the-bortle-dark-sky-scale/)

El límit zenital `NELM = 7,93 − 5·log10(1+10^(4,316−SQM/5))` aproxima la detecció d'estrelles en V a ull nu adaptat a la foscor. Fa servir l'SQM com a aproximació de la brillantor necessària per a la fórmula i no representa l'agudesa visual individual. L'extinció diferencial Kasten–Young, el crepuscle i el tall de l'horitzó DEM actuen com abans. [Fórmula i procedència d'Unihedron](https://www.unihedron.com/projects/darksky/NELM2BCalc.html)

El fons artificial ordinari afegeix RGB lineal neutre amb intensitat `0,024·r/(r+4)`, modulada pel crepuscle. És una compressió de pantalla, separada del càlcul del límit. A ull nu, l'opacitat de cada punt també segueix una resposta de pantalla comprimida basada en magnitud, `1/(1+10^(0,4·(m−3,8)))`, compartida amb el picking. La mida del punt a ull nu es redueix al 75% i se suprimeixen els pics ornamentals. Aquesta resposta és independent de l'SQM i conserva els paràmetres fotomètrics dels modes manuals i el dibuix instrumental existent.

El catàleg de reserva s'oculta del render i del picking quan es registra Gaia general. El catàleg general ja incorpora el suplement brillant necessari. La correcció evita dibuixar punts de reserva i punts Gaia simultàniament. En la prova intermèdia a Barcelona, els candidats al llindar de dibuix van baixar de 548 a 21 en ocultar el catàleg de reserva.

## Captures i mesura WebGL

Aquestes captures corresponen a l'ajust XOCL inicial. [Captures posteriors amb la resposta estel·lar i la Via Làctia actualitzades](../../navegacio-cel/README.md#contrast-nocturn-automàtic-i-manual)

Chrome amb Gaia i DEM reals. Hora fixa 2024-12-01 23:00 UTC, azimut 180°, altura 54°, FOV horitzontal 85°, gir 0°, ull nu. Sol i Lluna sota −67° als tres punts, extinció 0,25 mag/massa d'aire i horitzó DEM `REAL` de 25 km amb mostreig d'1°. La quadrícula, el compàs, l'equador i les marques NGC/IC s'han amagat. Les tres captures tenen 1138 × 770 píxels.

| Lloc | Fonts candidates al dibuix | Punts perceptibles | RGB medià del fons |
|---|---:|---:|---|
| [Barcelona](automatic-barcelona.png) | 21 | 19 | 41 / 41 / 41 |
| [Torroja del Priorat](automatic-torroja.png) | 575 | 409 | 19 / 19 / 18 |
| [Amitges](automatic-amitges.png) | 823 | 514 | 7 / 6 / 6 |

Els punts perceptibles són components de vuit veïns dels píxels on afegir les estrelles augmenta com a mínim 12 nivells d'un canal RGB de 8 bits. Les fonts candidates compten files de catàleg que passen el llindar, el perfil DEM i la projecció del camp. El fons correspon a la mediana RGB d'una regió alta amb les estrelles amagades. Consulteu les [mesures WebGL](mesures-webgl.json) i el [panell automàtic de Torroja](panell-viirs-torroja.png).

La prova verifica el canvi d'ubicació des dels controls, l'estat de les uniforms de render, el catàleg retingut, l'extrapolació amb confiança baixa i la desactivació. Les captures manuals a Amitges [B1](manual-bortle-1.png), [B4](manual-bortle-4.png), [B7](manual-bortle-7.png) i [B9](manual-bortle-9.png) donen respectivament 919, 506, 115 i 31 punts perceptibles. Han passat 286 proves de backend, la suite de frontend, el paquet esbuild i el validador d'esquelet. El `typecheck` global i el validador documental continuen mostrant incidències prèvies a aquesta iteració.

## Reproducció

Amb la biblioteca VIIRS instal·lada, `python -X utf8 tools/fit_viirs_xocl.py` retorna la graella d'índexs, els ajustos, els residus i la selecció imbricada en JSON. L'script d'ajust requereix NumPy, PyProj i SciPy. L'aplicació en execució usa els coeficients publicats i no requereix SciPy per a aquest model.

Engegueu `python tools/run_terralab3d.py` des de l'arrel de la branca amb VIIRS, Gaia i DEM preparats. En un altre terminal, indiqueu l'URL que s'ha obert al navegador a `TERRALAB_VIIRS_TEST_URL`. Podeu indicar un directori de sortida a `TERRALAB_VIIRS_EVIDENCE_DIR`. Executeu `node frontend/src/tests/viirs_contrast.browser.mjs`.
