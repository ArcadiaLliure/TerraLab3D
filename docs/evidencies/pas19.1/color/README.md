# Color estel·lar — BP−RP, B−V i sRGB

Revisió del 02/12/2026, base `e4aadc9`, branca `apilat-fotografic`. [Pas 19.1](../../../tasques/pendent/pas19.1-apilat-fotografic.md) i [política del Pas 5.1](../../../tasques/pendent/pas5.1-cataleg-estellar-simbad.md). Abast: cromaticitat d'entrada i validació del mateix camp; no inclou nebulositat, filtres Bayer ni balanç de blancs d'un model comercial.

## Causes comprovades

El revelat anterior preservava la cromaticitat d'entrada, però **això no validava el color del catàleg**. La funció Gaia era una paleta manual de cinc trams, amb salts als límits, i saturava el color a BP−RP=2,5. SIMBAD sense BP−RP usava Ballesteros B−V, tres longituds d'ona (610/550/460nm), un blanc de 6500 K i gamma 1/2,2. Eren dues aproximacions diferents. El frontend descodificava sRGB una vegada i el compositor el codificava una vegada: no s'ha trobat una doble gamma en aquesta cadena.

També hi ha un factor real en les dades. La consulta local Gaia abans de reconciliar, centre ICRS 83,82°/−5,15°, radi 1,3°, G≤15, conté **2.281 registres**, cap BP−RP absent: mediana 1,48315, **83,30% amb BP−RP>1**. Són índexs observats, no temperatures físiques inferides. El color càlid no es pot eliminar de tota la població per assimilar-la a una fotografia amb processament desconegut. La font assenyalada a la captura, B−V=0,02, dona blau-blanc en la prova de representació; no explica els punts grocs del voltant. [Distribució i exemples del pipeline](camp-i-pipeline.json).

## Mapa de transformació i oracle

| Etapa | Canvi | Comprovació |
| --- | --- | --- |
| BP−RP → cromaticitat | Retirar la paleta. Ajust propi de fotometria sintètica d'un continu de Planck a les bandes Gaia EDR3 i punts zero VEGAMAG | 4001 temperatures de 2000–40000 K; error relatiu d'interpolació exigit<0,1%, observat0,0451% |
| Johnson B−V | Conservar Ballesteros i domini[−0,4,2], prioritat Gaia quan BP−RP és finit; compartir la integral espectral posterior | Bandes diferents no es tracten com el mateix índex; B−V=0,02 és blau-blanc |
| Espectre → RGB | Integral energètica XYZ360–830nm, aproximació CIE1931 de Wyman eq.4, primàries sRGB i blanc D65; transferència IEC sRGB | Oracle CIE independent de 81 mostres, pas 5 nm, John Walker. Tolerància≤3/255 per canal en 12 temperatures; màxim2/255 |
| LUT i absents | LUT immutable per procés, consulta per recurs. NaN/Inf blanc neutre. Índex fora del continu: color d'extrem | Continuïtat en 20000 mostres, sense salts>1/255; índex original intacte.14 registres del con superen el domini de color |
| Publicació | `colorModelId=terralab.planck-srgb.v1` opcional al descriptor binari. Mateix layout; bytes/hash/versionament actualitzats pel coordinador | Prova de publicació de buffer i regressió de magnituds/identificadors |

No canvien exposició, corba de revelat, SNR, consulta, magnitud, astrometria, identitat, PSF ni contorns NGC. La normalització de luminància V3 ja existent s'aplica al nou color. L'ajust afecta el color compartit pels modes de representació, sense alterar-ne els llindars de visibilitat.

**Límit científic:** el resultat és una temperatura de color d'un continu equivalent, no Teff. Un sol índex no determina l'espectre real: línies, gravetat, metal·licitat, extinció i qualitat de mesura no queden reconstruïts. Es conserva l'enrogiment observat. L'error numèric de l'oracle no és una precisió astrofísica ni un calibratge Canon.

## Procedència i ús de les fonts

- [ESA/Gaia, passbands EDR3](https://www.cosmos.esa.int/web/gaia/edr3-passbands), fitxer oficial `GaiaEDR3_passbands_zeropoints_version2`, consultat per generar i contrastar l'ajust. Riello et al.2021, A&A649 A3; crèdits ESA/Gaia/DPAC i CU5/PhotPipe al README principal. Lectura de fotons ponderada per banda i diferència de punts zero Vega25,3385422158−24,7478955012. No es distribueix la taula de bandes ni cap registre estel·lar individual nou.
- [Ballesteros2012](https://arxiv.org/abs/1201.1809), eq.14: aproximació de B−V ja utilitzada, ara amb la mateixa sortida XYZ/sRGB.
- [Wyman, Sloan i Shirley2013](https://jcgt.org/published/0002/02/01/), eq.4/taula1: implementació pròpia de les equacions, sense incorporar el programa ni el document dels autors.
- [John Walker, Colour Rendering of Spectra](https://www.fourmilab.ch/documents/specrend/): programa declarat en domini públic, utilitzat localment com a oracle tabulat independent. [sRGB/D65, W3C](https://www.w3.org/TR/css-color-4/#color-conversion-code).

Totes les noves atribucions són també a **Crèdits i Llicències del README principal**. No es modifica la llicència del codi ni es dona per resolta l'autorització comercial pendent de les dades Gaia. Els fitxers de recerca es queden a `.runtime-apilat`, fora de Git; es publiquen el model matemàtic propi, hashes, mesures agregades i captures de l'aplicació.

## Proves i execució

```text
python -X utf8 tools/reference_stellar_color.py .runtime-apilat/passbands.zip .runtime-apilat/specrend.c docs/evidencies/pas19.1/color/oracle-espectral.json
python -X utf8 -m pytest backend/tests/test_stellar_color.py backend/tests/test_simbad_step51.py -q --tb=short
# 12 passed; després d'afegir la prova de publicació:
python -X utf8 -m pytest backend/tests/test_stellar_color.py::test_buffer_publica_model_color_i_valors_sense_mutar_cataleg -q --tb=short
# 1 passed
cd frontend
node src/tests/orion.browser.mjs http://127.0.0.1:56137 despres ../docs/evidencies/pas19.1/color chrome
node src/tests/orion.browser.mjs http://127.0.0.1:56137 despres ../docs/evidencies/pas19.1/color firefox
```

[Oracle espectral](oracle-espectral.json): toleràncies superades. El primer lector del programa de referència esperava `static const double`, però el fitxer original declara `static double`; es va corregir el parser abans de generar l'evidència. No es va confondre aquest error de lectura amb un error de color.

Dos recorreguts reals superats, sense errors JS/consola; mateixa consulta profunda reconciliada de 2211 fonts, mateix fons i mateixa llavor. Firefox i Chromium donen les mateixes estadístiques de píxels. Les 58 fonts brillants auditades conserven índexs/posicions dins de cada recorregut. El recompte brut 2281 i la selecció reconciliada 2211 són etapes diferents, no deteccions sobre una fotografia.

Build superat. `npm run typecheck` conserva els 11 errors previs d'`atmosphere_renderer.test.ts` i `GroundLightsLayerRenderer.ts`. `tools/validate_docs.py` conserva 13 incidències prèvies de 7.1/7.2; `tools/check_doc_links.py`, els 6 enllaços trencats previs. Cap incidència nova d'aquesta fita.

El log privat repeteix l'avís preexistent `WinError10054` d'`asyncio._call_connection_lost` en tancar els navegadors de prova (22:28:08 i 22:29:32–33). Les consultes i comprovacions han acabat abans del tancament; aquest avís continua pendent, tal com al [registre d'Orió](../orio/README.md).

Lliurament executable: entrypoint oficial reiniciat amb el codi `425b074` a `http://127.0.0.1:14398`, HTTP200. Una lectura del bridge real verifica62943 fonts generals i `colorModelId=terralab.planck-srgb.v1` al recurs `stars:general`, hash32e8eb979d2a05ab. Cal recarregar la vista perquè rebi el nou buffer. `main` es conserva a3eb3d93.

![Color espectral al camp real d'Orió](despres-chrome-revelat.png)

[Abans, paleta manual](../orio/despres-chrome-revelat.png), [informe Chromium](despres-chrome.json), [informe Firefox](despres-firefox.json). La població càlida continua visible: la correcció no pretén blanquejar-la. El fons revelat conserva mediana 2,0016/255, igual que abans de canviar el color.

Cost local mesurat: primera materialització24,92ms, mediana 1,53ms per 100000 índexs en calent, deu iteracions. És un cost per recurs, no per frame ni un benchmark global. No s'han repetit proves GPU de PSF/revelat inalterades ni suites d'òptica; es reutilitzen les evidències corresponents del Pas 19.1. No s'han tornat a baixar catàlegs SIMBAD/Gaia; només s'han consultat bandes instrumentals i referències per al nou model.

El Pas 19.1 i la política fotomètrica completa del Pas 5.1 continuen oberts pels límits ja documentats: fiabilitat del color de cada font, fotometria espacial del fons, resposta d'un sensor comercial i resta d'homologació. No hi ha fusió a main.
