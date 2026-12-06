# Pas 39: reducció inicial de dues passades de Voyager 2 pel mateix anell

Els dos productes PPS de l'ε són del 24/01/1986, amb `σ Sgr`, banda efectiva de 0,264 μm i mostres cada 0,1 km. Els identificadors, hores d'inici i les quatre sumes SHA-256 consten al [manifest](../../../assets/uranus-rings/sources.json). Les etiquetes i taules originals són al [NASA PDS VG_2801](https://pds-rings.seti.org/voyager/pps/profiles.html), no dins del producte.

```sh
python tools/uranus_pps_profiles.py /ruta/biblioteca/uranus/VG_2801 --download
python -m unittest discover -s backend/tests -p test_uranus_pps_profiles.py
npm --prefix frontend test
```

| Passada | Finestra radial (km) | Mostres / profunditats censurades | Subtotal d’ED no censurat (km) | Radi ponderat no censurat (km) |
| --- | ---: | ---: | ---: | ---: |
| `PU1P01EI` entrada | 50.848–50.891 | 431 / 4 | 42,606 | 50.870,981 |
| `PU1P01EE` sortida | 50.734–50.762 | 281 / 14 | 35,626 | 50.748,358 |

Les finestres aïllen la feature de l’ε a cada perfil; no són amplades físiques. El radi ponderat varia més de 122 km entre passades i, per tant, no s’ha d’utilitzar cap dels dos com a radi circular fix. Els subtotals conserven el soroll amb signe i no integren el marcador `99` com si fos una mesura. No s'ha estimat l’ED complet, la incertesa del centre ni una brillantor reflectida a partir d’aquesta taula.

El [nucli radial](../../../frontend/src/domain/planetRingRadialProfile.ts) comprova l'àrea integrada de perfils uniformes i triangulars en diverses mides de píxel i el radi focal als dos àpsides. Són proves controlades abans de la projecció: encara no mesuren una imatge, l’eixamplament de l’ε, la resposta a cantell ni la fotometria del detector. El constructor de la malla i la prova CPU d’oclusió s’han separat de Saturn sense canviar-ne el material ni la presentació.

## Segon avanç: marc físic i radiometria

- El [manifest PDS4](../../../assets/uranus-rings/orbit-sources.json) fixa la solució d’ocultacions de French del 2020 i el nucli oficial de marcs en la mateixa versió. Baixeu les taules/FK i les etiquetes XML del [paquet PDS4](https://pds-rings.seti.org/pds4/bundles/uranus_occs_earthbased/uranus_occ_support/) a un directori extern. Amb les dependències del nucli i un LSK instal·lats: `python tools/uranus_ring_orbit_reference.py /ruta/arxiu /ruta/naif0012.tls 2026-07-09T00:00:00`.
- El programa ha extret **nou òrbites i sis modes**, inclosos els modes amb nombre d’ona nul o negatiu. Els nou marcs són ortonormals; el vector del periàpside de l’ε avança **1,363266°** en 24 hores amb el FK, no amb la rotació superficial. L’ajust PDS4 és una solució publicada el 2020, no s’ha donat per idèntica a la de l’article del 2024. El FK conté un marc per a λ, però la taula d’òrbites no proporciona un ajust de λ; el programa no en fabrica cap.
- L’adaptador SPICE transmet les obertures geocèntrica, topocèntrica i solar d’Urà quan té centre 799 i orientació. Prova reduïda amb `ura111.bsp`, DE440s i PCK00011, 09/07/2026 00:00 UTC, 41,3874° N i 2,1686° E: +74,190965°, +74,191023° i +72,391640°. Són obertures del pla de referència IAU, no una homologació de les projeccions individuals del FK.
- La [radiometria de referència](../../../frontend/src/domain/planetRingPhotometry.ts) s’ha contrastat amb una integració directa de la làmina per les dues cares i amb el límit d’obertures iguals. La conversió V conserva l’angle sòlid del píxel i l’extinció s’aplica un sol cop. És una computació prèvia al revelat encara no connectada al render: falten calibratge dels perfils `I/F` per família, projecció del cantell i evidències al mode foto.

## Primeres exposicions visibles verificades a MAST

Els dos productes ACS/HRC del [manifest MAST](../../../assets/uranus-rings/hst-sources.json) s'han baixat i verificat byte a byte. Són del programa GO-9823, visita 02 del 25/08/2003, de 250 s cadascun amb `CLEAR1S/CLEAR2S`, no F606W ni Johnson V. Són exposicions de desenvolupament de la **mateixa** visita, no una mostra de validació independent. Amb els FITS en un directori extern: `python tools/uranus_hst_calibration.py /ruta/arxiu`.

La conversió `SCI × PHOTFLAM / EXPTIME` conserva la incertesa d’`ERR`, exclou píxels marcats a `DQ` i deixa 902.133 i 903.678 mostres vàlides de 1.048.576. Els plans encara són en la geometria distorsionada del detector: cal aplicar distorsió/àrea o rectificar amb flux conservat, modelar PSF i llum planetària, i usar l’espectre solar en la mateixa banda abans d’obtenir `I/F`. No s’ha ajustat encara la brillantor de μ o ν amb aquestes exposicions.

### Perfils ACS/HRC a les anses: prova de projecció, no de brillantor dels anells

Per reproduir, instal·lar les dependències opcionals de `tools/requirements-uranus-rings.txt` i executar `python tools/uranus_hst_ansae.py /ruta/arxiu`. La reducció integra l’àrea sòlida dels píxels amb el SIP del FITS, sense deformar ni remostrejar la imatge. Per a la radiància es combina el PAM geomètric i la divisió per l’àrea sòlida: per als FLT amb flat, això equival a dividir el flux espectral per l’àrea de referència al CRPIX. Vegeu [ACS DHB §5.1](https://hst-docs.stsci.edu/acsdhb/chapter-5-acs-data-analysis/5-1-photometry). La intersecció de raigs amb el pla dels anells usa una primera geometria geocèntrica de [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html), declarada al manifest. El centre de cada píxel es classifica en una franja radial de 400 km; aquesta és la graella de reducció, **no** la resolució efectiva ni l’amplada dels anells. S’acumulen els dos sectors de ±20° per separat, ponderats per àrea sòlida; es conserven les llacunes DQ i el soroll formal del detector.

| FITS, 25/08/2003 | Hora central UTC | Obertura geocèntrica | Fase | Àrea de referència (sr) | Desviació mediana del limbe provisional |
|---|---:|---:|---:|---:|---:|
| `j8oa02gxq_flt` | 19:20:11 | −17,3884° | 0,0755° | 1,65172 × 10⁻¹⁴ | 0,272″ |
| `j8oa02h5q_flt` | 19:57:11 | −17,3894° | 0,0766° | 1,65160 × 10⁻¹⁴ | 0,259″ |

El perfil de 97.600–98.000 km de la primera exposició dona 1,15 × 10⁻⁵ en una ansa i 8,07 × 10⁻⁶ en l’altra (erg s⁻¹ cm⁻² Å⁻¹ sr⁻¹, equivalent CLEAR). La diferència és molt superior al soroll formal del detector (~4 × 10⁻⁸). **No és una mesura de μ:** inclou la llum dispersada del planeta. El disc HRC està saturat i el centre calculat pel limbe és només un diagnòstic aproximat, no una astrometria validada; l’error angular de l’ajust ja supera la graella de 400 km. Cal reproduir el registre amb llunes brillants i la substracció del disc convolucionat amb la PSF, com en [de Pater et al.](https://doi.org/10.1029/2025JE009404), i determinar la resposta solar de la banda abans de publicar un `I/F`. Cap perfil provisional alimenta el simulador ni s’empaqueta. Les dues exposicions no són una validació independent. Proves reproduïbles: `PYTHONPATH=tools python -m unittest discover -s tools/tests`.

### Petjada bidimensional del píxel

El nucli de domini integra perfils uniformes i triangulars sobre el quadrat del píxel, no sobre un interval min–max amb pes uniforme. Retalla l’àrea amb les dues vores radials i integra el pendent sobre l’àrea retallada. Per una banda uniforme de 2 km i integral 0,4 km, amb gradient de 10 km/píxel en cada eix, la mitjana diagonal és 0,038; amb el mateix gradient en un sol eix, és 0,04. Una banda triangular asimètrica conserva el senyal en subdividir el píxel en 2×2, 4×4 i 17×17. Tot això correspon al radi aproximat com a funció afí dins cada píxel: encara cal tractar curvatura, cantell, oclusions i PSF en connectar-ho al renderitzador.

### Voyager ISS: referències primàries en tres geometries de fase

El [manifest ISS](../../../assets/uranus-rings/voyager-iss-sources.json) fixa tres parelles PDS3 d’imatge i etiqueta, baixades i verificades amb SHA-256. `python tools/uranus_voyager_iss.py /ruta/arxiu` llegeix les imatges GEOMED de 1000×1000 píxels signats de 16 bits, valida també la capçalera interna VICAR i aplica el factor `REFLECTANCE_SCALING_FACTOR`. No es torna a aplicar l’exposició: el producte ja és en `I/F`. Les mostres negatives es conserven; els zeros poden incloure vores o absència de dada i no equivalen a I/F zero mesurat.

| Producte primari | Càmera | Exposició | Escala I/F per DN | Fase al centre d’Urà |
|---|---|---:|---:|---:|
| `C2679019_GEOMED` | Estreta / CLEAR | 15,360 s | 10⁻⁵ | 16,0511° |
| `C2684650_GEOMED` | Ampla / CLEAR | 7,680 s | 10⁻⁵ | 87,6650° |
| `C2685219_GEOMED` | Ampla / CLEAR | 96,005 s | 10⁻⁶ | 174,7012° |

La primera és candidata a l’original de [PIA01977](https://science.nasa.gov/photojournal/uranus-rings/) (distància a Urà 2,515 milions de km, càmera estreta i CLEAR). La tercera coincideix amb la descripció d’exposició i contrallum de [PIA00142](https://science.nasa.gov/photojournal/uranus-ring-system/). La identificació gràfica exacta no s’ha verificat. La del mig és la referència de ζ de [Hedman et al. 2023, §2.1](https://doi.org/10.3847/PSJ/acd53f). Els angles de la taula són angles **al centre del planeta** amb l’observador Voyager 2, obtinguts a [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html); a aquestes distàncies l’angle local a la pols no ha de coincidir amb el central. Cap de les tres exposicions és una calibració d’oposició des de la Terra.

El lector troba 7.260, 138.434 i 37.157 mostres negatives respectivament. Són encara plans del detector amb fons instrumental. Per mesurar I/F normal i reconstruir perfils falten el registre de l’apuntament, la geometria per píxel, la tria de zones no contaminades i la comparació reservada fora de l’ajust. No s’ha copiat cap imatge al producte.

### Primera mesura local de l’ε a l’aproximació de Voyager 2

Reproducció: `python tools/uranus_voyager_projection.py /ruta/iss /ruta/nuclis`. Baixar els nuclis del [manifest d’apuntament](../../../assets/uranus-rings/voyager-spice-sources.json) i l’FK i la taula del [manifest orbital](../../../assets/uranus-rings/orbit-sources.json) a `/ruta/nuclis`; el procés valida tots els SHA-256. El CK [SEDR del node PDS](https://pds-rings.seti.org/voyager/ck/vg2_ura_version1_type1_iss_sedr.txt) descriu la plataforma només en instants discrets. El CK de la nau no n’és un substitut. El codi pren l’actitud de l’exposició i situa l’anell al temps d’emissió amb el centre NAIF 799 i el marc focal de l’ε. L’obertura planetocèntrica signada usa el pol del marc PDS4, amb convenció oposada a la IAU per als signes informats aquí.

A `C2679019_GEOMED` es pot ajustar una translació del punt de mira contra l’arc dominant projectat de l’ε. L’ajust fa servir 53 files; a les altres 52 de la mateixa presa, la mediana del residu radial absolut baixa de **1.209 km a 11 km** (percentil 90: 22 km). No és una validació independent de l’òrbita: el radi publicat de l’ε és l’àncora de l’ajust. Aquesta translació no es transfereix als altres fotogrames.

A 62 seccions de la mateixa imatge es resta un pedestal lineal determinat a banda i banda (250–400 km respecte de la línia central), i s’integra `I/F` dins de ±200 km amb les vores projectades de cada píxel. El resultat és **EW = 0,652 km** i **NEW = 0,618 km** (desè a norantè percentil de les seccions: 0,574–0,659 km) amb fase al centre de 16,05°, càmera estreta CLEAR. El NEW aplica el cosinus d’emissió local, no una obertura fixa a tota la imatge. L’interval és dispersió dins d’una sola presa, no un interval d’incertesa absolut. És una àncora fotomètrica local; no és ni l’opacitat ni una predicció per a la Terra. No s’ha recuperat la resposta de fase o PSF que permetria transformar aquesta mostra en un model de producte.

### Connexió experimental al detector HDR

La ruta de fotografia ara accepta una mostra simultània a l'estat topocèntric del centre 799: marc focal per component, perfil I/F en V, distància solar i procedència. Es rebutja una altra banda, qualsevol estat provisional, un canvi de data o d'observador, una previsualització temporal, l'absència d'HDR o de seguiment. En absència de mostra no hi ha cap canvi visual i no es crea la capa GPU. L'aplicació **encara no proporciona cap mostra validada de producció**.

La capa resol el perfil subpíxel, diferencia ocultació i ombra solar, i suma el senyal V lineal al framebuffer de càmera abans de saturació i revelat. Reaprofita el nucli gaussià de la PSF, no les ales instrumentals ni la difracció completa. No toca els materials, etiquetes o marcadors dels planetes ni Saturn. És un raster de referència acotat; la franja de cantell, la projecció no resolta i la superació del pressupost es deixen fora sense amplades artificials. No valida visual, telescopi ni fotografia d'Urà a la Terra.

Prova GPU reproduïble: `cd frontend && CHROMIUM_BIN=/ruta/chromium npm run test:uranus-ring-browser`. En Chromium/SwiftShader, amb un únic perfil **sintètic de prova**, regió de 56×56 píxels i càmera V3, la diferència de pic respecte del fotograma sense anells és 0,00829 sobre el pedestal. El centre del disc i els píxels de fora del marc no canvien; treure la mostra recupera el fotograma original. L'error màxim entre el raster CPU i el senyal llegit a la sortida GPU és 7,7×10⁻⁶; reduir a la meitat la transmissió V redueix a la meitat el senyal del raster. La prova comprova el cablejat i les unitats, no la brillantor real dels anells.

### HST/WFPC2: l’ε a fase terrestre, amb una visita reservada

El [manifest WFPC2](../../../assets/uranus-rings/hst-wfpc2-sources.json) fixa cinc exposicions amb els FITS `c0m` (DN), `c1m` (DQ) i `c3t` (transmissió total del detector). Reproducció: `python tools/uranus_hst_wfpc2.py /ruta/arxiu`, amb aquests fitxers, l’espectre CALSPEC i els nuclis referenciats al manifest (fit i FK PDS4 i LSK). El codi separa els píxels vàlids, usa `DN × PHOTFLAM / EXPTIME` ([calibratge WFPC2 de STScI](https://www.stsci.edu/instruments/wfpc2/Wfpc2_hand4/ch8_calibration9.html)), l’àrea de referència SIP de PC1 i el [Sol CALSPEC](https://www.stsci.edu/hst/instrumentation/reference-data-for-calibration-and-tools/astronomical-catalogs/calspec) a 1 UA, ponderat per la resposta a fotons de cada `c3t`. A F547M obtenim un pivot de 5483,89 Å i 185,93 erg s⁻¹ cm⁻² Å⁻¹ per al Sol de referència. **F547M no és Johnson V.**

Per a cada presa, el centre s’ajusta amb el limbe del planeta, no amb l’arc de l’ε. A les quatre preses F547M el residu angular medià de l’ajust és 0,0046–0,0056″. El marc focal de l’ε ve del fit i FK PDS4 i es calcula al temps d’emissió. Els dos sectors de ±14° són al voltant dels **àpsides** de l’ε, no necessàriament les anses de màxima elongació a la imatge. L’amplada equivalent normal (NEW) integra `|sin B|·I/F` en la finestra radial de ±1.500 km, amb un pedestal lineal independent a cada costat. Es conserven els resultats negatius en comptes de retallar-los.

| Presa / programa | Banda | Fase central | NEW al costat del periàpside (km) | NEW al costat de l'apoàpside (km) |
|---|---|---:|---:|---:|
| `u43h0102m` / 7429, desenvolupament | F547M | 0,0332° | 0,325 | 0,943 |
| `u3y30203m` / 6818, reservada | F547M | 0,1055° | 0,379 | 0,719 |
| `u62m1003r` / 8634, reservada | F547M | 2,4482° | 0,078 | 0,689 |
| `u8oj0105m` / 9725, reservada | F547M | 0,2699° | −0,0004 | 0,361 |
| `u9ng5101m` / 10870, obertura geocèntrica 0,605° | F606W | 2,7284° | No mesurat | No mesurat |

Les dues primeres preses, de programes diferents i amb obertura comparable, coincideixen en quin costat és més brillant, però el valor a l’apoàpside difereix un **24%**. No es pot atribuir aquesta diferència només a l’angle de fase: són exposicions i orientacions del detector diferents. Els valors de la presa 9725 al costat del periàpside són compatibles amb no-detecció sota aquest mètode; no se’n dedueix que l’anell tingui brillantor zero. La presa F606W falla el registre del limbe i no s’ha utilitzat per corroborar F547M. Les finestres de ±1.000 i ±1.500 km serveixen de diagnòstic de la sensibilitat a PSF i fons, no com a barres d’error absolutes. Falten la correcció/validació temporal i CTE, modelar les ales de PSF, i la conversió espectral a V. Aquestes mesures encara no s’emeten al simulador.

### Transport Python → detector, sense paquet de producció

L’adaptador SPICE pot carregar un recurs local opcional `uranus_ring_model.json` al mateix directori que `kernel_manifest.json`. El nucli focal PDS4 ha d’estar instal·lat al manifest de nuclis amb el nom i l’empremta del [manifest orbital](../../../assets/uranus-rings/orbit-sources.json). Si el recurs falta, no és vàlid, no hi ha el marc focal o la fase/obertures queden fora de l’ajust, no es mostra el component i Urà no canvia. No hi ha canvis a les efemèrides del cos ni a Saturn.

El recurs declara esquema `terralab.uranus-ring-model.v1`, versió, banda V, estat validat, SHA-256 del marc, productes primaris i productes de validació disjunts. Per component: marc PDS4, el·lipse focal, perfil i cel·les amb vuit nodes d’integral radial **I/F·km**, no NEW ni profunditat òptica. L’ordre dels nodes és fase, obertura signada a l’observador i obertura signada al Sol (l’eix del Sol varia més ràpid). No s’infereixen cel·les d’angles no validats, ni es creua el pla. Els components asimètrics poden aportar una segona forma i integral per a l’apoàpside amb el model cosinus declarat explícitament. Cap fitxer de producció amb aquestes dades forma part del repositori encara.

La prova d’integració ha executat SPICE real amb DE440s, ura111 per al centre 799 i l’FK PDS4. Amb un recurs **sintètic de test** i un observador a 41,3874° N, 2,1686° E, 25 m el 09/07/2026 a 00:00 UTC, el detector rep el quaternió focal i el senyal del component. Sense el recurs, el JSON d’Urà no incorpora aquest camp; amb el recurs, els altres camps d’Urà coincideixen amb la base (exceptuant el cronòmetre CPU). Es pot reproduir amb `TERRALAB_URANUS_TEST_KERNELS=/ruta/nuclis PYTHONPATH=backend/src:backend/tests python -m unittest backend/tests/test_uranus_ring_model.py`. Són proves de transport i geometria, no una homologació de la fotometria sintètica ni del rendiment a fotogrames complets.

### Registre ACS/HRC amb Ariel i Miranda

Les dues preses de la visita GO-9823 ara s’alineen amb Ariel (NAIF 701) i Miranda (705). El [manifest ACS](../../../assets/uranus-rings/hst-sources.json) fixa les seves posicions relatives a Urà amb [Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html) i les llavors de cerca al detector. S’ajusten les ales de cada lluna excloent tots els píxels amb DQ; la translació WCS només s’accepta si les dues fonts concorden a menys d’1 píxel respecte de la translació comuna. No s’utilitza el senyal dels anells per triar el centre. És el criteri de registre de [de Pater et al.](https://doi.org/10.1029/2025JE009404), amb una implementació pròpia; l’ús de la geometria relativa geocèntrica continua essent una aproximació.

| Presa | Centre amb llunes (x, y; origen 0) | Residu màxim de les dues fonts | Diferència respecte del limbe saturat |
|---|---:|---:|---:|
| `j8oa02gxq_flt` | 532,10; 564,46 | 0,81 px | 31,47 px |
| `j8oa02h5q_flt` | 531,78; 565,25 | 0,92 px | 30,68 px |

Les dues exposicions no són una validació fotomètrica independent. El residu de les llunes comprova la translació relativa, no és una cota d’astrometria absoluta. L’anàlisi del limbe anterior queda disponible amb `--limb-only`, opció necessària per reproduir les xifres de la primera taula ACS. El nou registre no resol la llum dispersada del planeta; la reducció continua sense produir I/F dels anells μ i ν.

### ACS/HRC: banda CLEAR calibrada i prova de sensibilitat de μ/ν al fons

El [manifest de transmissió ACS](../../../assets/uranus-rings/hst-acs-throughput-sources.json) fixa les taules STScI del mode `ACS HRC MJD#` i el Sol CALSPEC. `python tools/uranus_hst_acs_band.py /ruta/fits /ruta/transmissio` reconstrueix el pas de banda sencer amb [STSynphot](https://stsynphot.readthedocs.io/) i el comprova contra cada FITS. Pivot sintètic **5471,23 Å** (el FITS indica 5471,27 Å); diferència de `PHOTFLAM` inferior al **0,002%**. La irradiància solar equivalent a 1 UA, ponderada per la resposta a fotons, és **134,106 erg s⁻¹ cm⁻² Å⁻¹** en les dues exposicions. Aquesta banda ampla continua sense ser Johnson V.

`python tools/uranus_hst_dust_diagnostics.py /ruta/fits /ruta/transmissio` converteix a I/F i compara tres fons empírics: graus 2/3/4 en radi logarítmic del cel i quadràtic en angle, ajustats fora de μ i ν. Integra els residus en les finestres radials de les bandes amb la normalització `μ_obs·I/F`. El valor següent és l’interval entre eleccions de fons, **no** una incertesa estadística ni una mesura que s’hagi d’empaquetar:

| Presa | ν, ansa + (km) | ν, ansa − (km) | μ, ansa + (km) | μ, ansa − (km) |
|---|---:|---:|---:|---:|
| `j8oa02gxq` | 0,0002–0,0008 | 0,0013–0,0016 | 0,0010–0,0025 | 0,0046–0,0064 |
| `j8oa02h5q` | 0,0015–0,0018 | −0,0002–0,0005 | 0,0042–0,0048 | 0,0060–0,0074 |

Fora de les bandes, el residu robust del fons és ~2% a ν i 3,3–3,7% a μ. Amb ν, fins i tot canvia el signe en una ansa. Per tant, les dues preses no justifiquen donar per mesurada la brillantor de les bandes. Cal ajustar la llum dispersada del planeta amb totes les preses, avaluar-ne la resposta amb senyal injectat i reservar una altra visita. La prova de banc només recupera una banda inserida sobre un fons conegut i comprova que l’ajust fora de banda no l’absorbeix.

### ACS/HRC: apilat per òrbita i llum dispersada del detector

El [manifest d’òrbites](../../../assets/uranus-rings/hst-acs-orbits.json) identifica 27 fitxers FLT originals de [MAST](https://mast.stsci.edu/), amb SHA-256, filtre, data i geometria. La visita GO-9823/02 inclou les vuit preses CLEAR de 250 s; l’exposició F814W de la mateixa visita no forma part de l’apilat. Es reserven GO-10102/B0 i B1 com a controls independents de la plantilla. Les referències provenen d’altres visites de GO-9823 i GO-10473, amb un altre angle de vista o una altra orientació al detector. No s’incorpora cap FITS al repositori.

Per reproduir la reducció: `python tools/uranus_hst_acs_stack.py /ruta/fits /ruta/transmissio > perfils-acs.json`. Es verifica la resposta espectral de cada presa, s’alinea l’apilat amb el centre d’Urà (àncores de llunes i registre relatiu sobre el patró interior), es conserva l’orientació del detector i es fa la mediana sense píxels marcats pel FITS. La plantilla estima el patró fora de les franges dels anells en les visites de referència, amb dues visites vàlides com a mínim per píxel. Només s’integra una banda si tots els intervals radials d’una ansa conserven almenys el 80% de mostres i dotze píxels vàlids. No s’omplen les zones sense cobertura. És una prova reduïda del mètode de [de Pater et al., §2.3](https://doi.org/10.1029/2025JE009404), no pas la reproducció de les seves 159 preses HRC/CLEAR ni una calibració en Johnson V.

En aquesta reducció, `ObsSub-LAT` es tracta com a latitud **planetodètica**, tal com especifica [Horizons, quantitat 14](https://ssd.jpl.nasa.gov/horizons/manual.html#obsquan). El manifest conserva el valor original i es transforma amb l’el·lipsoide d’Urà (25.559 × 24.973 km). Per exemple, −17,388388° passa a una obertura planetocèntrica de −16,644734°, comprovada amb el producte escalar de la línia de visió ICRF i el pol IAU. Els perfils ACS provisionals anteriors d’aquest document no són mesures homologades i no s’han de combinar amb els nous.

| Òrbita de ciència | Preses registrades | Residu robust fora de bandes | ν: cobertura mínima per ansa (+ / −) | μ: cobertura mínima (+ / −) |
|---|---:|---:|---:|---:|
| GO-9823/02 | 8/8 | 5,53% | 37,1% / 30,4% | 0% / 0% |
| GO-10102/B0 (control) | 4/4 | 3,38% | 13,3% / 27,1% | 0% / 0% |
| GO-10102/B1 (control) | 2/2 | 3,97% | 41,3% / 41,5% | 0% / 0% |

Hi aporten dades quatre òrbites independents (dues preses per a `j8oa08` i `j8oa09`, tres per a `j9dh32` i dues per a `j9dh33` (la tercera no té prou mostres estables)). A `j9dh31` només es registra una presa i es rebutja el grup complet. Malgrat que la plantilla té suport en **407.560** píxels del detector, aquest suport no cobreix totes les franges de cap ansa: el mínim de μ és zero perquè almenys un interval radial no té cap mostra vàlida. El residu de les zones de fons no és una incertesa dels anells. El programa **no emet cap amplada equivalent** d’aquest experiment. Cal triar més visites per l’angle de posició **al detector** i comprovar la cobertura projectada abans de descarregar-les; no és suficient tenir més exposicions amb la mateixa orientació.

### ACS/HRC: les 159 capçaleres i l'orientació del detector

S'han identificat els **159 FLT CLEAR** i les **30 finestres d'apilat** de [Showalter (2026)](https://doi.org/10.5281/zenodo.18284983). S'ha verificat cada capçalera primària de MAST amb una lectura parcial dels FITS (prop de 7,3 MiB per al conjunt consultat, en lloc de més d'1,5 GB de píxels). La separació cronològica independent reprodueix exactament els 30 grups publicats. L'[inventari de cobertura](../../../assets/uranus-rings/hst-acs-coverage-selection.json) conserva els identificadors i el resultat geomètric, no els fitxers de l'article.

`python tools/uranus_hst_acs_archive.py /ruta/capçaleres > inventari.json` reconstrueix l'inventari amb les capçaleres MAST i JPL Horizons (una geometria per finestra, no una astrometria per fer fotometria). `python tools/uranus_hst_acs_coverage.py inventari.json --targets j8oa02.1 j90sb0.1 j90sb1.1 --baseline j8oa08 j8oa09 j9dh32 j9dh33` projecta les franges on calen almenys dues visites de referència. Fa servir la WCS lineal, marges de preselecció i cap dada de brillantor. No compta les finestres germanes d'una mateixa visita com a validació independent. Els angles instrumentals, reduïts mòdul 180°, només abasten **69,08–73,63°**. Amb totes les visites candidates, el mínim de cobertura per interval radial es queda al **7–15% per ν** i **28–43% per μ** en la preselecció. És una predicció amb marges, diferent de la cobertura mesurada als FITS. Augmentar el nombre de visites amb la plantilla simple no resol per si sol el buit a les anses.

El diagnòstic `--multiscale` de la reducció separa el fons suau de cada exposició apilada del patró de detall del detector, inspirat en el mètode publicat. Les bandes es tapen també en calcular el fons suau. La plantilla de detall es construeix amb altres visites i només s'interpolen forats fins a quatre píxels amb suport local. La prova d'injecció sintètica comprova que una banda inserida dins la màscara no altera el fons estimat i recupera el senyal on hi ha cobertura. No és una estimació de la incertesa en dades reals.

Amb les quatre visites de referència anteriors, el residu robust fora de bandes de GO-9823/02 passa de **5,53% a 3,44%**, i la cobertura mínima de ν passa de **37,1% / 30,4% a 70,0% / 68,1%**. Als dos controls GO-10102, la cobertura mínima de ν queda entre **46% i 56%**. μ continua amb intervals sense cobertura o per sota del 5%. L'algorisme no emet cap amplada equivalent: cal mantenir aquesta condició i validar qualsevol nou fons contra controls i observacions complementàries.

S'han descarregat i reduït nou FLT nous de les tres primeres finestres seleccionades. Les àncores obtingudes a partir de les llunes als FITS concorden amb els centres independents de Showalter dins d'1,1 píxels (comparant els mateixos orígens de coordenades). `j9ng41` admet 3/3 preses i contribueix a la plantilla; `j9dh35` i `j9ng42` només 1/3 cadascuna i es rebutgen com a apilats. Amb aquesta plantilla ampliada, l'ansa positiva de ν a GO-9823/02 arriba al **82,9%** de cobertura mínima, però retorna un residu integrat de **6,40 m** de NEW, gairebé deu vegades l'ordre de magnitud independent publicat per a 2003. L'altra ansa només cobreix un **76,8%**, cap dels dos controls GO-10102 arriba al 80% i μ continua sense suport suficient. És un **candidat diagnòstic rebutjat**, no una mesura que es pugui convertir a luminància o empaquetar. El llindar de cobertura és necessari, no suficient. La prioritat és contrastar el patró residual amb comprovacions independents, no pujar la brillantor del model.

### WFPC2/PC1: terme de color de l'ε i pèrdua de llum a la finestra radial

La [taula VII i l'equació (7) de Karkoschka (2001)](https://doi.org/10.1006/icar.2001.6596) donen un continu amb pendent espectral 0,09 ± 0,06 per a les partícules dels anells densos. `python tools/uranus_hst_wfpc2_color.py /ruta/arxiu` l'integra amb el Sol CALSPEC i les respostes de fotons originals PC1/F547M i [Johnson V de STScI](https://ssb.stsci.edu/trds/comp/nonhst/johnson_v_004_syn.fits). Per als quatre FITS F547M, el multiplicador a V és **0,999980**, amb interval **0,999978–0,999991** si només es varia el pendent publicat. La fracció del senyal solar exclosa per quedar fora del domini del model és inferior a 9 × 10⁻⁹. Això quantifica el terme cromàtic per al continu publicat; no significa que tots els espectres siguin equivalents ni que els recomptes originals estiguin validats. No s'aplica als anells de pols.

`python tools/uranus_hst_wfpc2.py /ruta/arxiu --empirical-psf` comprova la pèrdua a la finestra radial sobre el FITS original. Detecta Ariel, Umbriel, Titania i Miranda quan són presents, amb posicions geocèntriques de [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html), recompte original i màscara DQ. Estima la fracció retinguda pel tall de ±1.500 km i la fracció absorbida en restar el fons local. També corregeix la latitud planetodètica quan ajusta el limbe en aquest diagnòstic. El marc focal PDS i el temps al cos no canvien. Les llunes tenen un disc finit i el senyal es normalitza dins de vuit píxels: **són un control empíric, no una PSF òptica absoluta**. Es rebutgen les fonts o sectors amb recuperacions no físiques; no es corregeix automàticament cap mesura.

| Presa | NEW brut (+ / −, km) | Recuperació empírica a ±1.500 km (+ / −) | NEW si només es corregeix la finestra (+ / −, km) |
|---|---:|---:|---:|
| GO-7429 `u43h0102m` | 0,325 / 0,944 | 0,808–0,846 / 0,811–0,846 | 0,384–0,403 / 1,116–1,164 |
| GO-6818 `u3y30203m` (control) | 0,379 / 0,719 | 0,810–0,841 / 0,806–0,837 | 0,450–0,468 / 0,859–0,892 |
| GO-8634 `u62m1003r` | 0,099 / 0,690 | 0,472–0,706 / 0,470–0,707 | 0,140–0,210 / 0,977–1,469 |
| GO-9725 `u8oj0105m` | no detecció / 0,361 | 0,377–0,514 / 0,373–0,510 | no detecció / 0,708–0,968 |

Amb poc angle de fase i obertures semblants (primera i segona files), les fraccions empíriques són comparables i els intervals no es toquen: ni el terme cromàtic ni la pèrdua de finestra expliquen la discrepància. Amb obertures petites la quadratura del perfil esdevé molt més sensible a la PSF, de manera que una mateixa correcció no serveix per a totes les preses. La diferència encara s'ha de separar de fons estructurat, variació geomètrica i transferència de càrrega del CCD, sense aplicar a un anell estès la correcció calibrada per a estrelles puntuals del [manual WFPC2](https://www.stsci.edu/files/live/sites/www/files/home/hst/instrumentation/legacy/wfpc2/_documents/wfpc2_dhb.pdf). No s'ha publicat un perfil V com a calibrat.

### WFPC2/PC1: vuit controls addicionals i comprovació amb anses falses

S'han reduït vuit preses F547M addicionals dels programes GO-6818 i GO-8634. Els productes MAST `c0m/c1m/c3t`, els hashes i la geometria de cada presa consten al manifest; cap d'aquestes preses entra en un ajust. El diagnòstic `--empirical-psf` aplica exactament el mateix extractor a tres corbes de control situades a +6.000, +8.000 i +10.000 km de l'ε. Les finestres i les franges laterals no coincideixen amb els anells estrets ni amb la vora interior de ν. Són testimonis de fons estructurat, no un model del fons local ni una correcció a restar automàticament.

- **GO-7429/1997, àncora:** residus absoluts de les anses falses fins a **0,033 km (+)** i **0,061 km (−)**, davant 0,325 km i 0,944 km a l'ε.
- **GO-6818/1997, control original:** el màxim fals a l'ansa positiva és **1,364 km**, davant **0,379 km** a l'ε. Els altres dos controls, a angles de fase 0,0894° i 0,1384°, donen ε de **0,135 / 0,714 km** i **0,140 / 0,983 km** (+ / −). En una de les preses el fals positiu arriba a **0,987 km**. Les discrepàncies no es poden atribuir només a la fase o a la PSF.
- **GO-8634/2000–2001:** quatre dels set FITS que s'han analitzat mostren una ansa negativa entre **0,430 i 0,690 km** i els altres tres mostren residus negatius, dos molt per damunt del senyal. Un control exterior retorna **−27,477 km**. Aquest residu signat és incompatible amb un senyal reflectit de l'anell i demostra que la resta lineal del fons no funciona en totes les geometries.

Això limita què es pot afirmar: hi ha un senyal compatible amb l'ε en diverses exposicions, però no una calibració d'ansa comparable entre totes. Per validar-la cal reconstruir i restar el patró de difracció d'Urà i demostrar que no produeix el mateix senyal en finestres de control; no n'hi ha prou a mitjanar les mesures.

### WFPC2/PC1: prova directa amb un disc convoltat i Tiny Tim

S'ha executat [Tiny Tim v7.5 de STScI](https://www.stsci.edu/hst/instrumentation/focus-and-pointing/focus/tiny-tim-hst-psf-modeling) des del commit oficial `c3d06efb1d951fc0e47a367476c4fa6c0d96bb67` amb `-fcommon` per al compilador actual. S'han calculat 21 PSF per a set FITS F547M originals: PC1, posició del limbe arrodonida al píxel més proper per presa, filtre intern F547M, espectre de cos negre a 5.772 K com a aproximació solar, diàmetre 12″ i tres desplaçaments de focus (−4, 0 i +4 μm). Aquests focus són una anàlisi de sensibilitat, no mesures del focus real. No s'incorporen ni codi, ni binaris, ni PSF de Tiny Tim al producte.

Reproducció de cada model, en el directori `models/<root>_<focus amb signe>` (per exemple, `u43h0102m_+0`), amb la ruta de Tiny Tim a `TINYTIM`:

```sh
printf '6\n588 470\nF547M\n2\n5772\n12\nN\n0\nmodel\n' | "$TINYTIM/tiny1" model.par
"$TINYTIM/tiny2" model.par
```

Per a altres preses, la coordenada s'obté amb `--empirical-psf` (`limb.centerDetectorXY`). `python tools/uranus_hst_wfpc2.py /ruta/arxiu --tinytim-psf models` conserva la geometria focal PDS. La projecció del disc oblat integra el limbe per subpíxel, utilitza quatre components positius de variació suau i els convolta amb la PSF normalitzada. L'ajust només usa els píxels vàlids del disc (radi normalitzat <0,83), mai els anells ni les anses de control. La prova d'injecció verifica en dades sintètiques que aquesta tria no absorbeix un anell feble fora del disc.

| Presa | NEW candidat abans (+ / −, km) | NEW amb el disc convoltat, focus nominal (+ / −, km) | Màxim absolut dels controls abans → després (km) |
|---|---:|---:|---:|
| `u43h0102m` | 0,325 / 0,944 | 0,365 / 1,004 | 0,061 → 0,049 |
| `u3y30203m` | 0,379 / 0,719 | 0,432 / 0,748 | 1,364 → 1,376 |
| `u62m1003r` | 0,099 / 0,690 | 0,103 / 0,489 | 0,188 → 0,138 |
| `u62m1303r` | 16,333 / −46,488 | −1,137 / 2,068 | 27,477 → 1,705 |

L'ajust reprodueix l'interior del disc amb un residu relatiu robust entre **0,82% i 1,12%** en les set preses. Redueix molt la contaminació en algunes, però no en totes: el control `u3y30203m` continua pitjor que el senyal de l'ε, i `u62m1303r` continua amb residus molt alts. Això separa una part de la difracció del disc d'altres estructures no explicades (p. ex., patrons del detector o fonts discretes). Variar el focus no resol els controls reservats; cap d'aquests NEW candidats s'activa com a perfil V.

### Commutador fotogràfic d'Urà

A **Cel → Sistema solar → Anells d’Urà** hi ha un control independent d'Anells de Saturn. Apagar-lo només retira l'aportació al detector fotogràfic; no modifica el disc d'Urà, l'òrbita, el marcador ni els altres cossos. Tornar-lo a obrir només permet usar una mostra vàlida per a l'observador, l'instant i la geometria actuals. El commutador no inventa la brillantor si el paquet V falta. Les proves de l'estat UI→detector fan servir un perfil sintètic etiquetat i comproven també que el control de Saturn no afecta Urà.

### WFPC2/PC1: impulsos no marcats al fitxer de qualitat

La falsa ansa més intensa de `u3y30203m` està dominada per un grup compacte de píxels **DQ=0**, amb un pic de **95,29 DN** a (324,407) davant la mediana veïna de **2,09 DN**. En canvi, la mateixa ansa de l'ε té els pesos més grans repartits en molts píxels, no en aquest grup. El FITS original no permet afirmar si el grup és un raig còsmic, una font puntual o un altre artefacte.

`python tools/uranus_hst_wfpc2.py /ruta/arxiu --outer-outliers --tinytim-psf models` conserva la presència de l'anell i només repeteix els controls externs amb una màscara objectiva. Amb la mediana local 7×7, com a mínim el 90% de veïns DQ vàlids i el [guany i soroll de lectura de PC1 de STScI](https://www.stsci.edu/instruments/wfpc2/Wfpc2_hand4/ch4_ccd14.html), marca excessos positius ≥8σ aproximades; un únic pas pot incloure veïns ≥3σ. El domini està limitat a més de 4.000 km de l'ε i a menys de 66.000 km del centre, abans de ν: no es toquen l'anell ni les finestres del seu fons. Es manté la mateixa pantalla de qualitat per a tots els controls, sense substituir píxels per flux sintètic ni canviar el FITS.

| Presa | Màxim absolut dels controls amb disc convoltat, abans → després (km) |
|---|---:|
| `u43h0102m` | 0,049 → 0,049 |
| `u3y30203m` | 1,376 → 0,200 |
| `u3y30103m` | 0,960 → 0,887 |
| `u3y30303m` | 0,220 → 0,220 |
| `u62m1003r` | 0,138 → 0,138 |
| `u62m1303r` | 1,705 → 1,705 |
| `u8oj0105m` | 0,052 → 0,052 |

A `u3y30203m` la màscara detecta quatre grups (29 píxels), inclòs el grup de nou píxels del pic. Reduir aquest fals positiu fa més interpretable el control, però **no** resol la discrepància de l'ε ni valida les altres preses: `u3y30103m` i `u62m1303r`, reservades, encara presenten residus problemàtics. No es converteix aquest diagnòstic en una correcció de producció.

### Detector HDR: subpíxel, quasi-cantell i ombra

`CHROMIUM_BIN=/ruta/chrome-headless-shell npm --prefix frontend run test:uranus-ring-browser` comprova la sortida de `CameraImageRenderer` en WebGL2 amb Chromium/SwiftShader. El recurs és sintètic i no distribueix dades dels anells. Totes les mesures són diferències respecte de la captura sense anells, amb el mateix camp i detector.

| Cas | Resultat del banc |
|---|---|
| Banda de 60 km vs 2 km, amb la mateixa amplada equivalent | Mateix senyal integrat al detector (quocient 1,000 en aquesta projecció; tolerància de la prova 1%). |
| Obertura de 12°, il·luminació lateral invertida | S'inverteix l'ansa a l'ombra; la finestra ombrejada conserva el 17,5% i l'11,5% del senyal de l'ansa il·luminada a les dues orientacions. Les finestres són més amples que el nucli de l'ombra i inclouen llum de les vores. |
| Obertures de 0,5° i 2° | Senyal nul a 0,5° amb el límit actual d'anell prim; senyal no nul a 2°. No valida la brillantor a cantell, que necessita un perfil vertical o un límit físic independent. |
| Canvi de posició del planeta amb la mateixa mostra fotomètrica | Abans es mantenia la textura antiga (diferència màxima 0,00829 respecte d'un recàlcul). Ara la posició, la distància, els radis i l'orientació invaliden la memòria cau i el resultat coincideix amb un recàlcul. |

Aquesta prova valida la rasterització i l'ordre de composició amb el detector, no substitueix ni una comparació geomètrica amb dades independents ni la validació fotomètrica.

### Contrast geocèntric del marc focal amb JPL Horizons

S'ha obtingut una taula primària de [JPL Horizons](https://ssd-api.jpl.nasa.gov/doc/horizons.html) per al centre 799: `CENTER='500@399'`, `EPHEM_TYPE='OBSERVER'`, `QUANTITIES='14,15,17,20,24'`, `CSV_FORMAT='YES'`, `TLIST_TYPE='CAL'` i les hores UTC de sota. La resposta identifica `ura184_merged`; el càlcul local usa els nuclis NAIF DE440s, ura111, PCK00011 i naif0012, i el marc focal del [manifest PDS4](../../../assets/uranus-rings/orbit-sources.json). La sèrie de 2007 cobreix el [creuament del pla arxivat al PDS](https://pds-rings.seti.org/urpx/), amb el cas del costat no il·luminat abans del creuament.

`python tools/uranus_horizons_geometry.py /ruta/horizons.txt /ruta/nuclis` utilitza les dependències opcionals del banc HST (Astropy hi instal·la PyERFA). Converteix les latituds planetodètiques de Horizons a planetocèntriques amb `tan B_c = (c/a)² tan B_d`. Calcula el marc local al temps d'emissió i l'angle de posició respecte del nord vertader de la data (precessió-nutació IAU 2006/2000A). Són resultats geocèntrics, no l'homologació de totes les projeccions topocèntriques. El pol focal PDS4 apunta en sentit contrari al de l'IAU: se'n conserva el signe a les cel·les fotomètriques; l’orientació de la línia projectada es compara mòdul 180°.

| Hora UTC | Obertures Terra/Sol Horizons (°) | Obertures Terra/Sol ε PDS4 (°) | Diferència d’angle de posició (°), mòdul 180 |
|---|---:|---:|---:|
| 2007-07-28 12:00 | +0,571664 / −1,396868 | −0,575772 / +1,396816 | +0,002628 |
| 2007-08-16 12:00 | −0,008456 / −1,195664 | +0,003370 / +1,195669 | +0,002685 |
| 2007-08-22 12:00 | −0,224340 / −1,132126 | +0,219051 / +1,132143 | +0,002750 |
| 2026-07-09 00:00 | +74,194584 / +72,390461 | −74,189569 / −72,389193 | +0,009065 |

Un cop igualades convencions, les obertures difereixen com a màxim 0,0053° a la vista i 0,0013° al Sol; les fases, 0,00004°. A cantell cal conservar el residu signat: una diferència petita en graus pot ser important per al temps exacte del creuament i no valida cap amplada ni brillantor vertical. El càlcul local amb l'IAU, sense el marc focal, coincideix amb l'angle de posició Horizons dins de 0,00004°. Comparar directament els angles en J2000 hauria introduït fins a 0,14° de diferència aparent. El PDS Viewer no ha retornat cap diagrama (HTTP 403); aquest és un contrast numèric auxiliar PDS4/JPL, no la verificació del Viewer.

### WFPC2/PC1: contrast del fons amb flancs angulars reservats

`python tools/uranus_hst_wfpc2.py /ruta/arxiu --tinytim-psf /ruta/models --outer-outliers --transverse-controls` compara dues reduccions de les mateixes dotze preses F547M. Es generen els models Tiny Tim a focus nominal i amb el centre arrodonit al píxel; la presa F606W no entra al contrast. En tots dos casos prèviament es resta el disc convoltat i es conserva la mateixa màscara. El model nou ajusta una superfície quadràtica robusta en radi i angle als flancs de 14°–28° de cada falsa ansa. L'avaluació és dins de ±14°; mai s'usen els píxels que s'avaluaran ni la zona de l'ε per ajustar. Tot el domini d'ajust queda entre els anells estrets i la vora interior de ν. Si falta un flanc o el suport radial, no s'ajusta. Una injecció sintètica dins de l'ansa comprova que l'extractor conserva l'amplada equivalent mentre elimina un pedestal corbat; això no equival a demostrar la recuperació d'un anell complet.

| Presa | Màxim absolut en falses anses abans → amb flancs (km) |
|---|---:|
| `u43h0102m` (àncora) | 0,049 → 0,089 |
| `u3y30103m` (reservada) | 0,887 → 0,845 |
| `u62m0403r` (reservada) | 1,496 → 1,079 |
| `u62m1303r` (reservada) | 1,705 → 2,615 |
| Mediana dels màxims de 12 preses | 0,204 → 0,269 |

Hi ha cobertura dels tres radis de control en totes les preses, però el màxim només baixa en 3 de 12. **No s'adopta aquesta correcció**: el fons suau dels flancs no prediu els residus al sector reservat de manera estable. Les mesures de l'ε no es retoquen i no es publica cap perfil. El resultat motiva una prova d'alineament per visita, separant els patrons que es mantenen en píxels del detector dels que es mantenen en coordenades del cel; no justifica augmentar l'ordre del polinomi.

### WFPC2/PC1: el desplaçament disponible no separa el fons fix i el lligat al planeta

`python tools/uranus_hst_wfpc2_registration.py /ruta/arxiu /ruta/models` compara tres preses F547M de GO-6818 i set de GO-8634. No són deu preses d'una sola visita: es comparen només parelles del mateix programa i s'informa el temps entre exposicions. Després de restar el disc amb Tiny Tim a focus nominal, es mesura exclusivament entre radis focals de 55.000 i 63.500 km, fora dels anells. S'exclouen els píxels marcats pel FITS i els impulsos detectats en aquesta franja. Es treu la mediana en intervals de quatre píxels de radi al detector per evitar que el pendent radial sol domini el contrast; es fa una mitjana 3×3 i es pren un punt cada quatre píxels amb suport complet.

El contrast de rang de Spearman compararia el mateix conjunt de píxels en dos registres: posició fixa al CCD i posició angular respecte del limbe d'Urà (WCS/SIP). Calen cinc píxels de desplaçament del centre i almenys 48 blocs comuns de bon suport; són regles de cobertura del diagnòstic, no llindars de detecció. Les proves sintètiques distingeixen un patró fix, un patró desplaçat i un gir del detector. No s'ajusta ni s'aplica cap plantilla fotomètrica.

| Programa | Parelles totals | Desplaçament <5 píxels | Màxim de blocs comuns amb desplaçament ≥5 píxels | Parelles vàlides |
|---|---:|---:|---:|---:|
| GO-6818 | 3 | 1 | 40 (∼22 píxels de desplaçament) | 0 |
| GO-8634 | 21 | 2 | 34 (7,61 píxels de desplaçament) | 0 |

Les dues assignacions no han quedat separades: aquestes preses no donen prou cobertura comuna simultània per atribuir el patró al CCD o a la llum dispersada d'Urà. L'anàlisi no exclou que coexisteixin totes dues contribucions. En comptes d'abaixar el llindar o d'estendre l'ajust als píxels dels anells, cal preseleccionar preses amb el limbe desplaçat però franges externes solapades, bona qualitat i obertures comparables. Les preses gairebé coincidents només serveixen per diagnosticar repetibilitat, no la referència en què roman fix el patró.

Una comprovació sí que és útil: `u3y30103m` i `u3y30203m`, separades vuit hores però amb els centres a només 0,17 píxels, coincideixen en **ρ de Spearman = 0,729** sobre 243 blocs. Part del residu és repetible encara sense els impulsos detectats, però en aquest cas tots dos registres són gairebé idèntics. No és base per escollir quin dels dos s'ha de restar.

### Ampliació de la cerca a 40 exposicions PC1 en la mateixa banda

La consulta [MAST de STScI](https://archive.stsci.edu/hst/archive_services.html) busca `WFPC2/PC`, filtre F547M i els tres noms d'arxiu `URANUS`, `URANUS-BLUE` i `URANUS-WFPC2-BLUE`. El 6 de desembre de 2026 ha retornat **40 exposicions d'11 programes**. S'han llegit els 80 FITS primaris `c0m/c1m` (ciència i qualitat). No s'empaqueten; el programa emet els identificadors i SHA-256 dels fitxers usats a la preselecció.

```sh
python tools/uranus_hst_wfpc2_prescreen.py --discover > cataleg.json
python tools/uranus_hst_wfpc2_prescreen.py --catalog cataleg.json --archive /ruta/fits --kernels /ruta/nuclis
```

Els FITS es poden obtenir a MAST amb `mast:HST/product/<obs_id>_c0m.fits` i `_c1m.fits`. S'usen els mateixos nuclis NAIF/PDS4 del contrast geocèntric anterior. La cerca no mira el senyal residual: només el limbe, les obertures, la geometria SIP i el mapa de qualitat DQ. Calcula un **màxim possible** de blocs amb cobertura comuna; el tall no inclou encara els impulsos que pot detectar una reducció completa.

Resultat: 8 exposicions massa de cantell per al model actual; 32 projectables, **496 parelles**, 485 amb almenys cinc píxels de desplaçament i **cap** amb els 48 blocs requerits. La millor continua sent `u3y30103m / u3y30303m`: 40 blocs de màxim, 22,35 píxels de desplaçament i un dia entre preses. La cerca fins i tot admet parelles entre programes i èpoques en aquest primer tall geomètric; restringir la comparació a preses quasi simultànies no milloraria la cobertura. No s'ha rebaixat la condició de cobertura ni s'han fet servir píxels dels anells com a control.

Aquest resultat descarta aquesta col·lecció PC1 **per al contrast de fons amb dues posicions**, no per a tota obtenció de fotometria. Hi ha una via independent: una consulta del mateix filtre i noms a **WFC3/UVIS** dona 15 exposicions en sis programes. Quatre són de GO-17187 (`iexf01crq`, `iexf02dqq`, `iexf03edq`, `iexf04f0q`) i consten com a quatre preses de 6 s en menys de deu hores. Són candidats de catàleg per contrastar un altre detector; encara no s'ha verificat el seu solapament amb FITS, la resposta instrumental ni que resolguin cap anell.

### WFC3/UVIS: dues parelles superen el filtre geomètric

La llista de productes MAST de [GO-17187](https://doi.org/10.57780/esa-d4mpx7j) retorna quatre exposicions individuals `FLT`, no `FLC`. S'han descarregat els quatre FITS i se n'han registrat l'identificador i el SHA-256 al [manifest](../../../assets/uranus-rings/hst-wfc3-coverage-sources.json). Les quatre preses són de 6 s, F547M, a la mateixa finestra del CCD2 (512×512 amb el mateix origen i binning), el 7 de gener de 2023 en 9,5 hores. La banda no és Johnson V. `PCTECORR=OMIT`: el FLT no incorpora la correcció de la transferència de càrrega, d'acord amb la [distinció FLT/FLC del manual WFC3](https://hst-docs.stsci.edu/wfc3dhb/chapter-2-wfc3-data-structure/2-1-types-of-wfc3-files). No s'han trobat píxels marcats com a saturats al disc (bits 256/2048 de [DQ](https://hst-docs.stsci.edu/wfc3dhb/chapter-3-wfc3-data-calibration/3-2-uvis-data-calibration-steps)); la qualitat de cada píxel es manté explícita.

`python tools/uranus_hst_wfc3_coverage.py /ruta/nuclis /ruta/fits/*_flt.fits` empra els mateixos nuclis NAIF/PDS4 del contrast geocèntric. El limbe ajustat amb WCS/SIP té un residu medià de 0,0040–0,0051″. L'obertura PDS4 és prop de −56,37°. Amb DQ=0 i ERR positiu finit, la cobertura de les dues anses de l’ε és del 89–95%. Per a ν és del 83–92%; per a μ, del 90–93%. Són percentatges de píxels vàlids a cada sector, **no deteccions**.

| Parella | Desplaçament del disc | Blocs de control comuns màxims |
|---|---:|---:|
| `iexf01crq / iexf02dqq` | 5,39 px | 51 |
| `iexf02dqq / iexf03edq` | 5,92 px | 58 |

Totes dues superen els talls geomètrics existents (5 píxels i 48 blocs) abans de cercar impulsos o restar el disc. Comparteixen `iexf02dqq`; no són dues validacions fotomètriques independents. Les altres quatre parelles no superen el desplaçament requerit. El pas següent és obtenir el residu de la PSF WFC3 i repetir el contrast amb els píxels efectivament utilitzables; no s'han activat perfils al simulador.

### WFC3/UVIS: el fons és repetible, però el petit desplaçament no en determina l'origen

S'ha convoltat un disc ajustat només amb els píxels interiors vàlids amb Tiny Tim v7.5 (mateix commit que a WFPC2), **UVIS2**, F547M, cos negre a 5.772 K, nucli de diàmetre 22″, focus nominal. Les coordenades del detector són el centre del limbe arrodonit després de restar `LTV1/LTV2` (p. ex., 1794, 1791). `tiny3` aplica la distorsió i la difusió de càrrega de la resposta puntal; no corregeix la pèrdua de transferència del FITS FLT. No s'incorporen ni es distribueixen els nuclis. Reproducció:

```sh
# Des de models/<root>; TINYTIM ha d'estar exportat.
printf '22\n2\n1794 1791\nF547M\n2\n5772\n22\n0\nmodel\n' | "$TINYTIM/tiny1" model.par
"$TINYTIM/tiny2" model.par
"$TINYTIM/tiny3" model.par
python tools/uranus_hst_wfc3_coverage.py /ruta/nuclis /ruta/fits/*_flt.fits --tinytim-psf /ruta/models
```

El residu interior medià relatiu de l'ajust és del **0,71–0,74%**. Després de restar el disc i el pendent radial, a la zona sense anells, la correlació de rang és:

| Parella | Blocs comuns | Registre detector | Registre centrat a Urà |
|---|---:|---:|---:|
| `iexf01crq / iexf02dqq` | 51 | 0,955 | 0,977 |
| `iexf02dqq / iexf03edq` | 58 | 0,940 | 0,926 |

La primera parella afavoreix lleugerament Urà i la segona, lleugerament el detector. No són independents, comparteixen la segona presa; tampoc s'interpreten els blocs com a mostres de soroll independents. El patró és repetible però el contrast **no permet atribuir-lo** ni aplicar una plantilla de fons. Cal una prova predictiva que deixi fora l'exposició objectiu i els píxels dels anells. No s'ha estimat cap perfil fotomètric amb aquest diagnòstic.

### WFC3/UVIS: predicció del fons amb una presa reservada

Amb `--tinytim-psf /ruta/models --holdout`, es reserva cada presa per torns. Es prediu el seu residu a partir de la mediana de les altres preses, en els dos registres (fix al detector i centrat a Urà). Cada bloc ha de tenir com a mínim dues mostres de referència vàlides en cada registre; els dos models es puntuen en el mateix suport comú. La prova només opera fora dels anells (55.000–63.500 km), amb la mateixa resta radial i mostra espacial que el contrast de correlació. Les unitats són electrons de la presa FLT després del model de disc i de retirar la mediana radial, **no** `I/F` ni magnituds.

| Presa reservada | Blocs | Residu absolut medià sense plantilla / detector / Urà (e⁻) | Percentil 90 sense plantilla / detector / Urà (e⁻) |
|---|---:|---:|---:|
| `iexf01crq` | 144 | 22,27 / 3,37 / 2,99 | 46,19 / 16,12 / 14,05 |
| `iexf02dqq` | 58 | 13,95 / 2,87 / 2,87 | 38,92 / 13,38 / 10,36 |
| `iexf03edq` | 133 | 20,16 / 2,91 / 2,35 | 47,01 / 7,82 / 8,22 |
| `iexf04f0q` | 140 | 19,35 / 3,34 / 3,19 | 49,14 / 12,03 / 8,66 |

El fons es pot predir en una presa no usada per l'ajust d'aquesta seqüència. El registre centrat en Urà redueix l'error medià entre el 79% i el 88% en els quatre casos, però tots són del mateix programa, del mateix dia i amb la mateixa orientació. Els models també es comporten de manera semblant: això **no identifica la causa física**, no justifica transportar la plantilla fins a l'ε i no valida la brillantor de ν o μ. Següent control: reservar zones en radi i injectar una banda artificial calibrada per mesurar pèrdua de flux abans d'estendre-ho als anells.

### ACS/HRC F606W: comprovació de la finestra de l’ε amb 10 i 80 s

El [programa HST GO-10473](https://www.stsci.edu/hst-program-info/download/hst/pdf/10473/)
preveia preses curtes i llargues de filtres idèntics. A la visita 31, els FITS primaris
de MAST confirmen una presa curta de 10 s i dues de 80 s (associació `j9dh31020`).
La presa curta no té cap píxel saturat al cercle central de 70 px; a les llargues
hi ha més de 40.000 píxels marcats com a saturats pel convertidor A/D al detector.

| FLT | EXPTIME | Ansa −: útil / total nominal | Ansa +: útil / total nominal | Pitjor cobertura mostrejada − / + |
|---|---:|---:|---:|---:|
| `j9dh31fwq_flt.fits` | 10 s | 125 / 133 | 121 / 130 | 90,2% / 88,5% |
| `j9dh31fzq_flt.fits` | 80 s | 126 / 134 | 118 / 129 | 85,1% / 86,9% |
| `j9dh31g3q_flt.fits` | 80 s | 121 / 132 | 122 / 133 | 90,2% / 39,8% |

La finestra és de 49.500–52.800 km, ±22° respecte de cadascuna de les dues anses,
amb projecció SIP i geometria [JPL Horizons](horizons-acs-f606w-visita31.json).
Els centres són nominals, no un registre subpíxel: es comproven nou desplaçaments
de centre (0 i ±20 píxels per eix); el mínim mostrejat **no** és una cota certificada
entre mostres. S’exclou DQ no zero i una guarda de quatre píxels al voltant de la
saturació (bits 256/2048, [manual ACS de STScI](https://hst-docs.stsci.edu/acsdhb/chapter-3-acs-calibration-pipeline/3-4-calacs-processing-steps)).
Cap dels dos sectors nominals de cap presa té píxels marcats com a saturats.
La primera llarga manté almenys un 85% a cada costat en el mostreig; la segona
cau al 40% en un costat. Per tant, es prioritza la primera i no s’apilen cegament.
La guarda no elimina la llum dispersada ni certifica una detecció. El registre
relatiu existent va rebutjar la màscara de la parella; cal un centre astromètric
independent per mesurar l’ε i estimar l’error del fons.

Reproducció (des de l’arrel del repositori; no s’hi distribueixen els FITS):

```bash
mkdir -p /tmp/hst-10473-31
for id in j9dh31fwq j9dh31fzq j9dh31g3q; do
  curl -fsSL "https://mast.stsci.edu/api/v0.1/Download/file?uri=mast:HST/product/${id}_flt.fits" \
    -o "/tmp/hst-10473-31/${id}_flt.fits"
done
python tools/uranus_hst_acs_bracket.py \
  docs/evidencies/pas39/horizons-acs-f606w-visita31.json \
  /tmp/hst-10473-31/j9dh31{fwq,fzq,g3q}_flt.fits
```

### Visita 31: centre independent amb Ariel i Miranda

El registre relatiu amb el fons es va descartar. En canvi, la presa de 10 s i la
primera de 80 s es poden centrar sense fer servir els anells: astrometria
d’Ariel (701) i Miranda (705) des de Hubble (`CENTER='500@-48'`, JPL Horizons)
i translació comuna del WCS/SIP. [Geometria i llavors](horizons-hubble-f606w-visita31.json).
Les dues llunes discrepen com a màxim 0,20 i 0,29 px de la translació respectiva.
A la curta el centre derivat de les llunes queda a 0,17 px del centre del limbe
mesurat independentment. No es força cap centre a la segona llarga sense dues
fonts fiables.

| FLT | Centre x, y (px, base zero) | Ansa − útil / total | Ansa + útil / total | Mínim mostrejat ±1 px − / + |
|---|---:|---:|---:|---:|
| `j9dh31fwq_flt.fits` | 516,25; 518,30 | 124 / 132 | 123 / 132 | 93,2% / 93,2% |
| `j9dh31fzq_flt.fits` | 515,95; 516,05 | 65 / 128 | 91 / 129 | 44,5% / 66,7% |

La cobertura astromètrica substitueix
la preselecció geocèntrica de dalt per a aquesta presa: els píxels exclosos no
són tots saturats; també compten altres senyals DQ i el marge de la màscara.
La mediana de la presa curta a l’ansa + entre 51.000 i 52.000 km és 41,16 e⁻/s,
contra 28,10 e⁻/s a la llarga. L’ansa − dona 25,27 i 22,56 e⁻/s. Aquests són
valors bruts del perfil, amb fons i conjunts diferents de píxels; **no** es
consideren flux de l’ε. Cal aparellar mostres en el mateix suport i provar un
model de llum dispersada fora de les finestres dels anells abans d’extreure’l.

```bash
python tools/uranus_hst_acs_bracket.py --registre-llunes \
  docs/evidencies/pas39/horizons-hubble-f606w-visita31.json \
  /tmp/hst-10473-31/j9dh31{fwq,fzq}_flt.fits
```

### WFC3/UVIS: prova amb una presa i una banda radial reservades

A cada ansa (±14°), es prediu el fons entre 58.000 i 60.500 km, fora dels
anells coneguts. L’ajust no veu la presa objectiu ni cap píxel d’aquesta
banda: només usa medianes cada 500 km a 55.000–57.500 i 61.000–63.500 km de
les altres tres preses. Es comparen un ajust lineal i un de quadràtic, sense
escollir el grau després de veure els resultats. El residu de partida ja té
restat el disc convoltat; no s’hi aplica la resta radial per píxel de l’altre
contrast WFC3.

| Presa | Ansa | Píxels | Error medià absolut abans → després (lineal), e⁻ | Fals senyal amb aparença d’anell (lineal / quadràtic), e⁻ |
|---|---|---:|---:|---:|
| `iexf01crq` | + | 186 | 21,02 → 7,12 | +0,31 / −2,81 |
| `iexf01crq` | − | 185 | 112,04 → 9,22 | −0,94 / +0,69 |
| `iexf02dqq` | + | 186 | 20,76 → 6,58 | −2,24 / −4,33 |
| `iexf02dqq` | − | 174 | 114,72 → 10,04 | +1,01 / +2,61 |
| `iexf03edq` | + | 185 | 20,84 → 6,69 | +0,17 / −2,45 |
| `iexf03edq` | − | 182 | 113,88 → 9,66 | +3,32 / +3,69 |
| `iexf04f0q` | + | 188 | 20,21 → 7,91 | −2,35 / −4,02 |
| `iexf04f0q` | − | 184 | 111,55 → 11,21 | −0,89 / −0,53 |

Es compara el senyal amb i sense injecció digital en el residu de la presa
reservada, amb perfil gaussià de prova centrat a 59.250 km i σ = 400 km, d’altura
2, 5 o 10 e⁻ per píxel. L’increment es conserva exactament perquè la resta
és additiva i l’ajust no veu l’objectiu: és un control de no contaminació,
**no** una validació òptica de punta a punta. El valor absolut és el control
que discrimina: una injecció de 5 e⁻ pot recuperar-se com 0,67–8,69 e⁻ segons
presa, ansa i model, i sense cap injecció hi ha un fals senyal de fins a
4,33 e⁻ en valor absolut. No s’ha mesurat l’ε o la pols feble ni s’ha activat
el perfil al producte. Abans de traslladar aquest ajust a un interval amb
anells, cal un control fora d’aquesta visita i una injecció abans de la
reducció amb resposta òptica.

Amb els FLT, nuclis i PSF de la secció WFC3 anterior (coordenades UVIS2:
1794,1791; 1797,1796; 1794,1791; 1795,1792 en ordre de les quatre preses):

```bash
OPENBLAS_NUM_THREADS=1 python tools/uranus_hst_wfc3_coverage.py \
  /ruta/nuclis /ruta/fits/*_flt.fits --tinytim-psf /ruta/models --radial-holdout
```

### WFC3: injecció amb òptica i contrast amb un altre programa

`--optical-holdout` refà l’ajust del disc després d’afegir als electrons de
la presa un senyal artificial ja convoltat amb la PSF de Tiny Tim: dos arcs
a 59.250 km, σ radial intrínseca de 100 km, ±28° al voltant de les anses,
integració per subpíxel 8×8 i pic al detector de 5 e⁻. Es comparen els mateixos
píxels vàlids i el mateix model de fons reservat amb i sense injecció. No es
torna a estimar el centre, la màscara ni la CTE, i no se simula el soroll de
fotons de la injecció. Cap FITS original es modifica.

A les quatre preses GO-17187, l’increment recuperat és 5,00 e⁻ en tots els
casos a la precisió indicada; reajustar el disc no esborra l’arc. Però
l’amplitud **absoluta** queda entre **0,64 i 7,53 e⁻** per als dos graus
assajats. En la imatge sense injecció, l’ajust deixa amplituds espúries de
fins a 4,36 e⁻ en valor absolut. Això separa una pèrdua per l’ajust del
disc, aquí negligible, de l’error del fons, que continua sent determinant.

Per contrastar-ho fora de la visita, s’han reduït tres FLT F547M de
[MAST GO-12463](https://archive.stsci.edu/proposal_search.php?mission=hst&id=12463)
amb la mateixa finestra UVIS2, 6 s i sense saturació al disc. Les anses del
control donen 46–50 píxels vàlids per presa (l’obertura del pla és d’uns 13°,
en lloc de 56°). No passen el llindar fixat de 100 píxels per ansa; no se
n’infereix ni flux ni límit superior, i no es relaxa el llindar. El contrast
independent requereix una visita amb més obertura o un control validat
específicament per a geometria més tancada.

| FLT (producte MAST) | UVIS2 XY del model | SHA-256 |
|---|---:|---|
| `ibwn02vdq_flt.fits` | 1798,1792 | `a414d5a953eb9c80250be70034a7872fc16d7b49d198d9590d2643008c701f0d` |
| `ibwn04lxq_flt.fits` | 1787,1792 | `48ee4a73620d13383a2c71f4ca2118de1d4c4a29db17a2cbe928b4a4bbe84bfa` |
| `ibwn06trq_flt.fits` | 1785,1792 | `985767cbefdf64760f52bd471e233d8a2e6306aa581579aefd1a682b8038c880` |

Per reproduir la prova, descarrega cada grup des de MAST per separat
(`mast:HST/product/<FLT>`), genera els nuclis Tiny Tim amb les coordenades
indicades i segueix l’ordre WFC3 anterior substituint `--radial-holdout`
per `--optical-holdout`. No es barregen els dos programes per formar una
mateixa predicció de fons.

### Contrast WFC3 extern: GO-17995, octubre de 2025

S’ha repetit la mateixa prova òptica, amb els mateixos llindars, sobre
quatre FLT F547M de 6 s de [MAST GO-17995](https://archive.stsci.edu/proposal_search.php?mission=hst&id=17995)
(`URANUS-MAPS`, UVIS2, finestra 512×512). La nova obertura és d’uns 71°
i sí que supera el tall del control reservat: 200–223 píxels vàlids per
ansa. El desplaçament relatiu màxim és de 4,00 px; aquest conjunt no és
apte per al contrast detector–Urà de 5 px, però sí per al control radial
amb què es compara aquí. No es combinen preses de GO-17187 i GO-17995.

| FLT | UVIS2 XY del model | SHA-256 |
|---|---:|---|
| `ifmk02tcq_flt.fits` | 1795,1795 | `9c5bc3e13098f0ca0f53b3a9b0a4ab156256acf08e501284a4e04397a397f4a9` |
| `ifmk05yiq_flt.fits` | 1793,1793 | `6d92d404346c1810b3fb084af71e553c26d039de692d43e2d80b30fe8dcd55d1` |
| `ifmk06z7q_flt.fits` | 1792,1793 | `4c2146762ffbc2bc84058fdbd883a0a2ed5934aafec8ca8c340a60267c22cb1f` |
| `ifmk07zpq_flt.fits` | 1792,1793 | `10e730fccc87d327dddb7f55d2f550c33bc2576cd5275983360d8f4d319f3ce1` |

L’increment recuperat es manté en 5,00 e⁻, però l’amplitud absoluta
amb la injecció va de **−0,10 a 8,31 e⁻** (signada, no limitada a zero).
Sense injecció, l’error d’amplitud va de −5,10 a +3,31 e⁻. Per tant, una
geometria més oberta i més píxels no han eliminat el fals senyal del fons.
Es replica la limitació amb una visita independent: cal un model espacial
diferent o controls que desacoblin la dispersió i la posició dels anells.
No és una mesura dels anells reals.
