# Pas 39 — Anells d’Urà: geometria, fotometria i mode foto

> **Estat:** pendent. **Estat funcional:** no implementat. **Origen:** planificat. **Abast vigent:** tots els anells catalogats i les seves extensions documentades, amb una única entrega de geometria, calibratge i validació al mode foto. Els blocs de sota són feina interna de la mateixa fita, no entregues separades.

## Descripció funcional

TerraLab3D representa els anells d’Urà amb mida real i orientació dependent de la data i de l’observador. Inclou els estrets **6, 5, 4, α, β, η, γ, δ, λ i ε** i les bandes de pols **ζ, ν i μ**; incorpora els perfils difusos documentats, sense comptar les extensions com a anells independents. Una vista des de la Terra no té l’aspecte d’una fotografia en contrallum de Voyager ni el d’una imatge infraroja processada del Webb. A ull nu no s’imposa una amplada o brillantor mínima. En **mode foto**, l’exposició i l’apilat poden revelar un senyal real que abans quedava sota el soroll, però no hi afegeixen anells ni en canvien el radi. Un control d’Urà és independent del de Saturn.

## Fonts a consultar

- **Radis, amplades i òrbites:** [taula del node PDS](https://pds-rings.seti.org/uranus/uranus_rings_table.html), [perfils PPS VG_2801](https://pds-rings.seti.org/voyager/pps/profiles.html) i [French et al., solució d’ocultacions](https://doi.org/10.1016/j.icarus.2024.115957) ([prepublicació](https://arxiv.org/abs/2401.04634)). Consultats. Les passades d’entrada i sortida no són intercanviables: cal conservar la geometria i els fitxers `.LBL`. Aquesta font dona opacitat i geometria, no l’`I/F` reflectit.
- **Anells densos a fase baixa:** [Karkoschka 2001, fotometria HST](https://doi.org/10.1006/icar.2001.6596) i [model fotomètric específic de l’ε](https://doi.org/10.1006/icar.2001.6598). Consultades les fitxes i els resums. El primer article indica **quatre anells fotometrats** i fase **0,03–3°**; és una àncora, no una calibració individual de tots els anells estrets. El programa HST és [GO-7429](https://esdcdoi.esac.esa.int/doi/html/data/astronomy/hst/7429.html). Els anells o grups no resolts es validen com a grup; no se’ls assigna un albedo individual mesurat que no existeix.
- **μ i ν:** [Showalter i Lissauer 2006](https://doi.org/10.1126/science.1122882), [estudi HST ampliat](https://doi.org/10.1016/j.icarus.2006.05.005) i [de Pater et al., perfils i espectres visibles i infrarojos](https://doi.org/10.1029/2025JE009404). Contrastats la descoberta, els perfils i una ruta de reproducció. L’ACS/HRC del GO-9823 té exposicions `CLEAR` identificades; la sèrie `F606W` de la reanàlisi és WFPC2 GO-10870. Verificar sempre el filtre real de cada FITS. Base de reproducció: visita 02 del GO-9823, productes des de `j8oa02gxq_flt.fits` fins a `j8oa02h5q_flt.fits`. No adoptar els colors de la composició divulgativa: els espectres indiquen un μ relativament blau i un ν relativament vermell.
- **λ, ζ i la pols en contrallum:** [Ockert et al. 1987](https://doi.org/10.1029/JA092iA13p14969) cobreix 15,5°, 21,0°, 89,5° i 172,5°, no l’oposició terrestre. Completar el ζ amb [de Pater et al. 2007](https://doi.org/10.1126/science.1148103) i [Hedman et al. 2023](https://arxiv.org/abs/2305.07190): els perfils de 1986 i 2007 difereixen. Modelar 1986U2R com una referència d’època de la regió del ζ, no sumar-lo com un segon anell permanent. [PIA00142](https://science.nasa.gov/photojournal/uranus-ring-system/) i [PIA01977](https://www.jpl.nasa.gov/images/pia01977-uranus-rings/) són evidència morfològica; per calibrar, [imatges ISS PDS](https://pds-rings.seti.org/voyager/iss/) i taules reduïdes pel projecte; les publicacions són referència de comprovació, no dades del paquet.
- **Reducció:** [documentació STScI d’ACS](https://www.stsci.edu/hst/instrumentation/acs/data-analysis/zeropoints). Si s’utilitza el FITS, cal verificar instrument i filtre, WCS, temps, unitats del producte, `PHOTFLAM`, correcció d’àrea de píxel si escau, geometria Sol–Urà–observador, PSF, llum dispersada del planeta i incertesa. No s’han descarregat ni reduït els FITS per redactar aquest pla.

### Dades primàries, bibliografia i redistribució

- **Font base del repositori de dades:** productes científics primaris de NASA PDS (ocultacions PPS, imatges ISS, etiquetes i geometria) i MAST (exposicions HST i metadades de calibratge). Obtenir les mostres i els perfils fotomètrics del projecte al nostre flux a partir d’aquests productes. Registrar al manifest el producte i versió exactes, la URL/DOI o l’identificador d’arxiu, la data d’accés, el SHA-256, els crèdits, l’estat de drets i l’ordre de reproducció. Guardar els fitxers originals a la biblioteca de dades, no al Git del codi: el Git conté el manifest, el procés de reducció propi i, quan pertoqui, derivats petits verificats.
- **Articles científics:** usar-los només com a referència bibliogràfica per a les equacions, la tria i interpretació dels paràmetres, i el contrast dels resultats. Citar autor, any, DOI i equació o secció pertinent als comentaris del codi; incloure la bibliografia i l’atribució dels arxius i instruments als crèdits de l’aplicació. No incorporar PDFs, captures, figures, taules reproduïdes o digitalitzades, textures divulgatives ni codi dels articles. Verificar el resultat amb càlculs i gràfics propis; una captura del producte és evidència del simulador, no una textura científica.
- **Producte comercial:** l’accés públic no acredita el dret de redistribució. Verificar cada producte i conservar-ne la prova de drets i els crèdits aplicables. Per mantenir l’abast acordat, empaquetar només dades en domini públic o CC0 verificats i derivats propis que no incorporin material protegit. Un producte protegit de tercers, de drets incerts o amb condicions incompatibles queda fora del paquet i dels derivats distribuïbles, encara que sigui accessible a l’arxiu. Si falta una font primària reutilitzable per a una prova obligatòria, registrar el bloqueig i no substituir-la per material editorial. Referències de política: [NASA PDS: dades de l’arxiu](https://data.nasa.gov/dataset/planetary-data-system-pds), [MAST: política d’ús](https://archive.stsci.edu/publishing/data-use) i [MAST: atribucions](https://archive.stsci.edu/publishing/data-attributions).

## Objectiu

Connectar una sola geometria d’anells a dues sortides: render visual i senyal lineal del detector. El radi, les vores, la brillantor integrada i la resposta amb angle i filtre s’han de poder contrastar per separat. Fer servir dades observades quan hi siguin; identificar els rangs, límits superiors o estimacions de família quan la banda no estigui resolta. No es considera calibratge que una captura simplement «s’assembli».

## Dependències

**Depèn de:**
- [Pas 8.6: SPICE i recursos del sistema solar](../completat/pas8.6.md).
- [Pas 19](../completat/pas19-modes-optics.md) i [Pas 19.1](../completat/pas19.1-apilat-fotografic.md): camp, detector i apilat existents.

**En depenen:** cap pas identificat.

## Codi existent a reutilitzar

- **Repositori actual:** `SaturnRingRenderer.ts`, `SolarSystemRenderer.ts` i `SkyPage.ts`: reaprofitar el pla persistent, transformació equatorial, muntatge, oclusió analítica pel planeta i cicle de vida. Separar el nucli comú del perfil de Saturn. Preservar el resultat actual de Saturn i les etiquetes, marcadors, colors i representació dels planetes. No reaprofitar els radis, colors, textura ni el mínim d’il·luminació de Saturn.
- `backend/src/terralab3d/infrastructure/adapters/ephemeris/spice_adapter.py`: centre NAIF 799, `IAU_URANUS` i vector cos–Sol. Fer servir el pla d’anells i el pol publicat coherent amb (a,e,arpi); no fer girar la línia dels àpsides amb la longitud de superfície de la textura.
- `ThreeSceneHostImpl.ts`, `CameraImageRenderer.ts` i `cameraPhotometry.ts`: reutilitzar detector, ruta HDR, resposta òptica i revelat. Comprovar per on entra un cos estès; no tractar els anells com punts estel·lars.
- **Projectes externs:** cap motor de referència necessari. Les fonts científiques no són textures ni llicències de codi.

## Flux tècnic

1. **Dades versionades:** descriptors per component amb radis en km des del centre, amplada, perfil de `τₙ`, elements i època, gruix si és observat, resposta fotomètrica per filtre/angle, unitats, incertesa, procedència i qualitat. Per als estrets, fes servir l’òrbita de la línia central i les vores segons longitud quan hi hagi dades. Exemple per orientar l’escala: 6→5 = 397 km entre radis centrals aproximats, 5→4 = 336 km, λ→ε ≈ 1.126 km. L’ε té (a) prop de 51.149 km i s’eixampla d’uns 20 km al periàpside a uns 96 km a l’apoàpside; aquesta asimetria no és soroll procedural. Per a μ i ν usa el perfil radial complet i un pic mesurat, no un anell prim en el punt de màxima brillantor.
2. **Projecció:** obtenir geometria topocèntrica a l’instant, obertures signades del pla per a observador i Sol, angle de fase i angle de posició del pol. Aplicar excentricitat i precessió a l’època correcta. Projectar tots els radis amb l’escala de món per quilòmetre que ja usa el cos: no confondre el radi mitjà del descriptor amb el radi equatorial de la font. Conservar les oclusions planeta–anells i calcular l’ombra que Urà projecta sobre els anells amb el vector solar, independentment de l’oclusió a la vista. Mantenir el límit de cantell finit: integrar el recorregut per un perfil vertical quan estigui documentat, o fer servir el límit d’anell prim, sense substituir-lo per una ratlla lluminosa d’amplada inventada.
3. **Fotometria:** `τₙ` dona transmissió; no és albedo ni llum emesa. Ajustar per separat la reflectància/fase de les bandes denses (incloent l’augment d’oposició quan el model publicat ho justifiqui) i la dispersió angular de la pols (contrast entre fase baixa i contrallum). No forçar una mateixa corba de fase a totes les famílies. Separar amplada geomètrica, amplada equivalent fotomètrica `EW = ∫(I/F) dr`, la seva normalització `NEW = |sin B_observador| · EW` quan és la convenció del conjunt, i profunditat equivalent d’ocultació. Comparar la mateixa definició, costat il·luminat o fosc, filtre i geometria; en vistes de cantell, reproduir la projecció/mesura del treball de referència, no dividir per zero.
4. **Render i mode foto:** usar un perfil procedural alimentat per dades, integrat sobre la petjada radial del píxel abans de renderitzar: si una banda és subpíxel, perd pic però conserva flux integrat, sense créixer. Convertir `I/F` a senyal de detector amb irradiància solar a Urà, filtre/eficiència, petjada angular, PSF i exposició del mode foto. Injectar a l’HDR lineal **abans** de saturació, revelat o codificació de color, sense doble exposició ni guany artístic independent. L’apilat millora la detecció d’acord amb el soroll de les preses, no la radiància. Si el perfil espectral és incomplet, identificar la banda de referència i no extrapolar-la a tot el visible com a mesura. Reutilitzar els controls òptics disponibles, sense afegir un selector de filtres fictici.

## Errors, cancel·lació i recursos

Si falta el centre 799, l’orientació vigent o el perfil vàlid, no dibuixar els anells amb una orientació genèrica ni un perfil de Saturn. Retenir la presentació existent d’Urà i indicar el recurs absent. No reciclar geometria d’una hora anterior quan canvia el temps. Recursos petits, versionats i persistents; descàrregues/validació fora del bucle de renderització. Invalidar lectures obsoletes si canvia el conjunt de dades; alliberar textures i materials en desmuntatge. Si el dispositiu no admet el camí HDR requerit, no presentar una reserva en sRGB com a fotografia calibrada.

## Tasques

- [ ] Auditar drets, procedència i atribució per producte, publicar el manifest i el procés de reducció propi, i afegir els DOI als comentaris i als crèdits de l’aplicació.
- [ ] Fixar l’inventari dels 13 anells i els components difusos, i registrar fitxer/taula, filtre, època i incertesa de cada descriptor.
- [ ] Extreure la part comuna del motor de Saturn sense regressió. Muntar Urà i afegir el seu control independent.
- [ ] Implementar la projecció subpíxel, oclusions i ombra planetària. Implementar corbes diferents per anells densos i pols, amb bloqueig de geometries o bandes no validades.
- [ ] Connectar la radiància dels anells als modes de visualització i captura, i documentar la reproducció exacta del senyal.
- [ ] Incorporar al manual, a l’inventari i al pla els recursos, els controls i les limitacions verificades. Afegir taules d’errors i captures amb paràmetres complets.

## Criteri de sortida

Els anells catalogats es projecten al lloc correcte, amb obertura, excentricitat i oclusió reproduïbles. En òptica/foto es veuen només quan el senyal ho permet. La validació quantitativa cobreix **anells densos, pols interior i pols exterior** sense reclamar que es resol cada banda en cada observació. Els residus es registren respecte de la incertesa publicada i del model de detector; els punts només ajustats no valen com a validació independent. Els casos sense incertesa o sense dada comparable s’identifiquen com a límits, no com a fotometria validada. La distribució supera l’auditoria de drets i atribució sense actius protegits de tercers. Saturn conserva el seu resultat i el disc/marcador d’Urà no es modifica. Totes aquestes condicions s’han de complir en la mateixa fita.

## Proves i evidències obligatòries

- [ ] **Geometria:** comparar radis/vores amb dues passades d’ocultació (quan existeixin) i projecció oberta, quasi de cantell i de costat no il·luminat. Provar l’ε als dos àpsides, correcte ordre radial, ocultació rere el disc i ombra al costat contrari del Sol. Comparar la projecció amb una geometria del [PDS Uranus Viewer](https://pds-rings.seti.org/tools/viewer3_ura.shtml).
- [ ] **Fase baixa, visible:** reproduir un conjunt HST per als densos i un conjunt/visita independents on es puguin mesurar l’ε i els grups resolts. Comparar perfils/flux integrat a les anses en la mateixa banda, amb la PSF i el fons planetari. Per a μ/ν comprovar les amplades equivalents i el contrast relatiu entre una banda visible i una segona banda publicada. Conservar una visita o perfil conegut fora de l’ajust.
- [ ] **Pols interior i contrallum:** ζ de 1986 i de 2007 amb l’època corresponent; λ i bandes detectades al voltant de 172,5°. Predir el canvi de jerarquia respecte de l’ε, no imitar el contrast de la còpia pública. A baixa fase, no convertir una no-detecció en una mesura de brillantor.
- [ ] **Mode foto i rendiment:** mateix camp, filtre i instrument amb temps d’exposició i nombre de preses diferents, pilars de flux abans de revelat i SNR. Testar flux constant sota reescalat subpíxel i en apropar-se al cantell, cap augment artificial de mida ni visibilitat a ull nu, commutador independent i comparativa de Saturn amb la base. Mesurar materials, càrrega de textures i cost del fotograma amb les mateixes condicions.
- [ ] **Distribució:** revisar que els fitxers empaquetats coincideixin amb el manifest i les seves proves de drets, i comprovar els crèdits a l’aplicació; cap fitxer editorial ni producte amb drets pendents al paquet.
- [ ] Evidència reproduïble: FITS/taula i identificador, data UTC, obertures, fase, filtre, exposició, PSF, unitats, perfil previst/observat i residus, captura visual i explicació dels casos incerts.

**Resultats verificats:** revisió del repositori i de les fonts. Encara no s’ha implementat, validat el calibratge ni executat cap prova d’Urà.

## Fora d'abast

Cap simulació de l’evolució dinàmica de la pols a totes les èpoques, cap mapa espectral continu on no hi ha dades, cap canvi als marcadors o al disc dels planetes, cap canvi a les efemèrides o al mode de Saturn, i cap textura basada en una fotografia de premsa.

## Instrucció per a Codex

Executa el Pas 39 de cap a cap en una branca separada des de la base verificada, només quan s’autoritzi la implementació. Primer registra les fonts, les unitats i els casos que es reservaran per validar; després integra geometria, fotometria i mode foto, i acaba amb les proves i evidències. No facis `merge`, no donis per calibrades les bandes no mesurades ni marquis el pas com a completat si falta una comparació obligatòria.

## Treball pendent

- [ ] Implementació i proves de la fita, inclosa la reducció pròpia de les visites escollides a partir dels productes primaris de NASA PDS i MAST. Cap segona fita prevista per completar els anells de pols.
