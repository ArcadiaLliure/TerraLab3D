# Biblioteca Gaia, gestió i profunditat local

Fita de l'1 de desembre de 2026 a `integration/navegacio-simbad`, directori habitual `F:/Python/TerraLab3D`, sobre `2c131a5f3afa3af4c4d28e4e241c2712cdb6eb1c`. Respon a la incidència de biblioteca inaccessible i tall de magnitud 8, i a l'ordre explícita d'oferir magnitud G màxima configurable. No avança `main` ni crea cap worktree. El [Pas 5.1](../../../tasques/completat/pas5.1-cataleg-estellar-simbad.md) continua parcial.

## Causes verificades i correccions

| Causa | Correcció |
|---|---|
| El gestor tractava Gaia local com una fila només informativa; Baixar instal·lat estava desactivat. | Baixar obre la fitxa Gaia o SIMBAD, amb entrada de magnitud i accions també amb dades instal·lades. |
| Obrir Baixar abans de rebre les metadades de capes deixava el gestor a la categoria inicial. | Conserva la fitxa demanada, selecciona la categoria i hi desplaça la vista quan arriba el catàleg real. |
| L'eliminació de variants TAP sense URL retornava abans de gestionar els fitxers. | Eliminació confirmada dels fitxers de la instal·lació activa Gaia, amb comprovació de confinament a la seva carpeta. Prova destructiva només en directori temporal. |
| El general, SIMBAD resident, el renderer, el control manual i la programació de consultes imposaven 8 en diverses rutes. | General sense filtre implícit; pressupost explícit de memòria per recompte i consultes locals per camp als tres modes. Visibilitat física separada de disponibilitat. |
| Càmera amb un límit fotogràfic alt però visibilitat/picking encara amb llindar d'ull nu. | Reutilització del límit autoritatiu del model fotogràfic existent, preservant extinció i crepuscle. |
| Previsualització sense seguiment amb només el general i un segon límit de 20.000 fonts globals. | Inclou els recursos residents profunds i reconstrueix en canviar-los. Les sessions explícites de traces conserven el seu comportament anterior. |
| Consultes cancel·lades durant el debounce i revisions reiniciades en recarregar el navegador. | Clau amb revisió d'observació, adopció de la revisió profunda del servidor i descart de cancel·lacions antigues. |
| Sector de tesel·les RA 355°→0° interpretat com descobert en preparar l'ampliació. | Normalització dels intervals abans de restar cobertura. Frontera G=8 sense buits entre general històric G<8 i tesel·les G≥8. |
| Identificadors de lots de procedències diferents podien perdre el namespace. | Namespace per fila conservat en merge/slice/reconciliació; `gaia-local` històric no es tracta com a `gaia-dr3` verificat pel sol número. |

## Biblioteca real preservada

L'arrel resolta pel punter habitual de l'usuari és `I:/TerraLab`. Gaia és a `data/sky/gaia`, SIMBAD a `data/sky/simbad`; els worktrees no són arrels de dades.

| Concepte | Valor verificat |
|---|---:|
| General Gaia històric | 62.723 registres, 1,731607 ≤ G < 8 |
| Tesel·les declarades / fitxers existents | 2.592 / 2.592 |
| Registres profunds declarats | 43.638.538 |
| Total Gaia declarat, general més profunditat | 43.701.261 |
| Magnitud màxima declarada | G=15 |
| SIMBAD adquirit | 40.811 registres fins a V≤8 |
| SIMBAD resident després dels filtres de domini | 40.416 fonts |
| General combinat | 62.943 fonts |
| Coincidències exactes / astromètriques | 14.477 / 25.029 |
| Suplements / ambigüitats excloses | 367 / 543 |
| Components Gaia / SIMBAD exclusos; qualitat | 147 / 296; 99 |

Els recomptes profunds provenen del manifest i de la presència dels fitxers; no s'han tornat a descomprimir 43 milions de registres per certificar individualment les files. La biblioteca històrica no acredita namespaces DR3 per nom de carpeta. No s'ha baixat cap registre estel·lar nou ni s'ha eliminat cap fitxer de la biblioteca real en aquesta fita.

SHA-256 del manifest Gaia abans i després: `f780322cade0661cf4a40c3fdf1c5c774cc46f04769226444639d4b176cbf05f`. La prova real d'adquisició fins a G=15, amb una funció de xarxa que falla si s'invoca, ha completat en **0,9248 s**, amb zero consultes TAP i contingut del manifest idèntic. Primer va detectar el sector RA 355°→0° com a pendent; la funció de guarda va impedir qualsevol consulta. S'ha corregit la cobertura abans de repetir aquesta comprovació.

## Adquisició incremental i servei

Gaia usa `gaiadr3.gaia_source_lite` del [mirall ARI](https://gaia.ari.uni-heidelberg.de/tap.html), camps `source_id, ra, dec, phot_g_mean_mag, bp_rp`. L'auditoria d'aquesta sessió ha consultat `capabilities` i `SELECT TOP 0` per verificar l'esquema: zero files d'estrelles adquirides. Les capacitats anunciaven sortida predeterminada 100.000 files, màxim 10.000.000; execució predeterminada 1.800 s, màxim 14.400 s. SHA-256 de l'XML de capacitats consultat: `a3e80743abf54ff75c75f1ab51652b1becf95255145d7b053b91487170f011da`. Són capacitats anunciades pel servei en aquesta consulta, no garanties de disponibilitat. [Ajuda UWS del servei](https://gaia.ari.uni-heidelberg.de/help.html).

El client comparteix el transport TAP asíncron seqüencial existent amb SIMBAD: màxim 20.000 files demanades, subdivisió abans d'arribar al límit, 32 MiB per resposta, almenys 1 s entre peticions, reintents limitats i respecte de `Retry-After`, cancel·lació i neteja del treball propi. Demana 1.080 s d'execució i limita l'espera a 1.200 s. L'augment de magnitud resta la cobertura local per regió i interval; no torna a adquirir el general ni tesel·les vàlides. Els lots nous tenen checksum, consulta, recompte i namespace DR3; els IDs es creen directament com `int64`. El diari permet reprendre. El manifest només es publica al final, amb còpia anterior conservada.

La instal·lació activa continua disponible durant una ampliació. La supressió no és recursiva: només fitxers enumerats a la instal·lació activa, manifest i diari, amb confinament verificat; les còpies històriques i fitxers aliens es preserven. No s'ha executat una adquisició estel·lar Gaia real més enllà de la cobertura local existent: la ruta nova té proves de servei simulat, i l'esquema remot s'ha verificat sense dades.

La vertical real del gestor també s'ha executat a la instància final `46e30a0`: missatge WebSocket `request_resource_download`, recurs `sky.stars.full`, variant `dr3`, magnitud màxima **15**, ja disponible. El gestor ha publicat **DOWNLOADING → READY** en **2.293,0 ms**, `downloadedBytes=0`, sense errors i amb el SHA-256 del manifest intacte. Aquesta operació ha restablert l'estat correcte de la variant, que conservava un error d'un intent antic. [Esdeveniments reals i hashes](gestor-reutilitzacio-gaia.json). La prova específica anterior amb guarda de xarxa és la que demostra zero consultes TAP per a aquesta cobertura.

## Contractes i pressupostos

Python manté selecció, reconciliació, banda i límits autoritatius. `star_catalog_status` publica cobertura completa separada dels residents (`gaiaLibrary`, `catalogMagnitudeLimit`). `observation_snapshot.queryMagnitudeLimit` determina la consulta segons mode. `request_catalog_snapshot.refreshLocal` rescaneja en un fil i renova els recursos. Els recursos estel·lars continuen binaris, versionats i persistents; no es retransmeten per frame ni es consulta TAP en moure la vista.

Les noves instal·lacions Gaia i la base SIMBAD tenen un pressupost de **100.000 registres generals**, sense tall fix 8. La consulta del camp té pressupost de **250.000 fonts**; un truncament es comunica explícitament. Les tesel·les continuen locals encara que no siguin residents. El telescopi consulta tota la profunditat del camp però conserva el llindar ambiental per representar-la; no s'ha introduït un nou guany visual telescòpic. La càmera reutilitza el model fotogràfic existent.

## Proves executades

Des de l'arrel, amb `PYTHONPATH=backend/src`:

```text
python -m pytest -q backend/tests/test_gaia_acquirer.py backend/tests/test_gaia_library.py backend/tests/test_star_catalog_selection.py backend/tests/test_simbad_step51.py backend/tests/test_simbad_batches.py backend/tests/test_observation_step19.py
42 passed in 2.97s
```

Després d'afegir exclusivament els controls de revisions i recuperació, s'han executat els fitxers modificats: `test_observation_step19.py` → **14 passed, 0,57 s**; `test_gaia_library.py` → **10 passed, 1,68 s**. Total: 45 casos diferents d'aquesta bateria. Cobertura de límit >8, recompte, zero xarxa, pausa/represa, cardinalitat, checksum corrupte, polaritat i RA wrap, frontera exacta G=8, IDs de 64 bits, namespaces i eliminació confinada. `test_resource_download_naming.py test_viirs_download_step71a.py` → **7 passed, 1,38 s**.

Frontend, a `frontend/`:

```text
npx esbuild src/tests/star_visuals.test.ts src/tests/observation_step19.test.ts src/tests/star_trails.test.ts --bundle --platform=node --format=esm --outdir=.test-dist
node .test-dist/star_visuals.test.js
node .test-dist/observation_step19.test.js
node .test-dist/star_trails.test.js
```

Resposta estel·lar: **21 comprovacions superades**. Traces: **69 comprovacions superades** a l'última execució, incloent més de 20.000 fonts, recurs profund, color uint8, canvi de versió i alliberament també quan desapareixen tots els catàlegs. Observació: superada; s'ha repetit només aquest fitxer en afegir les dues regressions de revisions.

L'entrypoint oficial ha compilat el frontend amb esbuild. `npx tsc --noEmit --pretty false` conserva **11 errors previs**: deu a `atmosphere_renderer.test.ts` (dependència `vitest`, import i uniforms opcionals) i un import a `GroundLightsLayerRenderer.ts`. No s'han atribuït a aquesta fita ni s'ha declarat el typecheck superat.

## Navegador, píxel i picking

```text
python tools/run_terralab3d.py
node frontend/src/tests/stellar_library.browser.mjs URL docs/evidencies/pas5.1/biblioteca-profunditat
```

Chrome headless, SwiftShader, viewport 1.280×850, data simulada 2025-12-15 22:35 UTC; observador habitual 41,212403° N / 0,807272° E. Azimut inicial 142,1°, altitud 31,6°, FOV 12°. El llindar manual **10** és una elecció explícita de prova per comprovar fonts >8, no una homologació de visió humana ni del model de Bortle. Càmera APS-C, 200 mm, f/2,8, ISO 1600, 30 s; telescopi 1.000 mm, obertura 150 mm, ocular 40 mm / 68°.

La prova ha superat gestió Gaia, Baixar instal·lat, recompte complet, rescan, magnitud G=16 enviada al gestor, píxel i selecció real. Intercepta totes les peticions de descàrrega i prohibeix eliminar recursos reals. [Resultat JSON](biblioteca-profunditat.json).

`node frontend/src/tests/resource_manager_stars.browser.mjs URL docs/evidencies/pas5.1/biblioteca-profunditat`: **superat** amb dos snapshots reals retinguts i després alliberats; Baixar obre automàticament la fitxa Gaia. Verifica recompte, profunditat, descripció vigent i absència de missatges tècnics heretats. No inicia descàrregues ni eliminacions. [Resultat i text de la fitxa](gestor-metadades-retardades.json). La captura del gestor s'ha actualitzat amb aquesta prova.

| Mode | G | V estimada | Diferència màxima de píxel activat/desactivat (8 bits) |
|---|---:|---:|---:|
| Ull nu, llindar manual 10 | 8,18744 | 8,48687 | 4 |
| Càmera amb seguiment | 10,15923 | 10,61374 | 253 |
| Càmera sense seguiment, mateixa font | 10,15923 | 10,61374 | 231 |
| Telescopi, llindar manual 10 | 8,99927 | 9,64424 | 250 |

La previsualització sense seguiment conté **129.415 instàncies**, inclosa la font profunda comprovada; el clic retorna el seu índex vigent, no el d'una versió anterior. Les identitats resoltes i les bandes originals consten al JSON; el namespace històric s'hi conserva explícitament.

![Controls de la biblioteca Gaia](biblioteca-gaia-gestio.png)

![Font profunda en càmera amb seguiment](estrella-superior-8-camera.png)

![Font profunda en telescopi](estrella-superior-8-telescopi.png)

La [captura sense seguiment](estrella-superior-8-camera-traces.png) prova presència i picking, però **no homologa la resposta fotomètrica de les traces**: amb el llindar manual de prova, l'alpha estable heretada produeix una concentració molt brillant i fa visible la vora del con consultat. Queda pendent corregir i homologar aquesta resposta dins del treball fotomètric del Pas 5.1; no es recupera el tall 8 ni es descarten dades per dissimular-ho. També es conserva la [captura d'ull nu](estrella-superior-8-ull.png).

Temps locals de la passada superada, des de consulta fins a publicació (amb memòria cau de fitxers prèvia): ull nu **306,8 ms / 3.307 fonts / 105.824 bytes**; càmera **759,7 ms / 66.083 / 2.114.656 bytes**; sense seguiment després del canvi de camp **709,2 ms / 66.692 / 2.134.144 bytes**; telescopi **207,0 ms / 6.144 / 196.608 bytes**. Són mostres puntuals; no constitueixen una comparativa abans/després ni una prova sostinguda de memòria o P95.

## Incidències de les iteracions i límits oberts

- Una primera prova va donar píxel nul a G=10 en càmera sense seguiment: recursos profunds absents de les traces. Es va corregir la inclusió.
- Es van produir timeouts en reprendre consultes després de canvis i recàrregues. Es conserven [estat 1](consulta-cancel-lada-primera.json), [estat 2](consulta-cancel-lada-segona.json) i [estat 3](consulta-cancel-lada-tercera.json). Les regressions de debounce i revisions s'han corregit.
- La primera comprovació de traces després de reconfigurar càmera va llegir el recurs abans de la nova consulta i va fallar. [Estat](traces-consulta-encara-pendent.json). La prova ara espera el recurs vigent i busca la mateixa direcció, sense reutilitzar un índex antic.
- El test històric del selector s'ha llançat contra una sessió ja triada manualment i ha fallat l'expectativa `automaticSelection=true`; aquesta expectativa exigeix servidor acabat d'iniciar. Repetit a la instància nova de `64e75fd`: **superat**, Combinat inicial automàtic, SIMBAD 40.416 / Gaia 62.723 / Combinat 62.943, recàrrega, teclat i dos Baixar que obren el gestor amb peticions interceptades. [Resultat](selector-catalegs.json) · [Captura](selector-catalegs-combinat.png).
- La captura ràpida del gestor va fallar en esperar l'entrada Gaia quan les metadades encara no havien arribat. S'ha corregit la navegació pendent. Dues execucions de la regressió nova van detectar el missatge antic `No hi ha acquirer per TAP_QUERY`, conservat a l'estat d'un intent anterior: ara es mostra una explicació llegible i l'acció actual continua disponible. La passada final ha superat totes les comprovacions.
- `python tools/validate_docs.py` i `python tools/check_doc_links.py`: executats després de completar aquest registre. Conserven les 13 incidències documentals i 6 enllaços trencats previs de 7.1/7.2, sense incidències noves d'aquest abast. `git diff --check`: superat.
- No s'han repetit les bateries completes de navegació, terreny, constel·lacions, DPR/FOV ni estabilitat sostinguda. Les evidències de la integració anterior es conserven; els criteris científics oberts de 5.1 continuen oberts.
- En desconnectar un navegador de prova, asyncio/Proactor ha registrat `ConnectionResetError: WinError 10054`. L'aplicació ha continuat responent; no s'ha declarat absent aquest avís ni s'ha modificat el transport fora de l'abast.

## Atribucions i lliurament

Les atribucions SIMBAD/CDS, Gaia/ESA/DPAC, mirall ARI, IAU-CSN i conversions fotomètriques consten a la secció existent del [README principal](../../../../README.md). La branca només distribueix codi, proves i evidències. No inclou NPZ/SQLite estel·lars, diaris d'adquisició privats ni permisos comercials inventats. Es conserva la llicència del codi. La redistribució dels continguts SIMBAD i l'autorització comercial Gaia continuen pendents.

Per provar-ho: des de `F:/Python/TerraLab3D`, executeu `python tools/run_terralab3d.py` i obriu l'URL anunciada. **Cel → Camp estel·lar → desplegable → Baixar Gaia** obre el gestor. Comproveu el total i G=15; indiqueu l'objectiu desitjat, per exemple 16, abans de prémer **Descarrega per lots**. El camp a ull nu continua depenent de l'ambient; per comprovar dades febles explícitament, ajusteu el llindar manual o useu càmera. Les dades instal·lades no es retallen en reduir l'objectiu.

Commits funcionals consolidats i publicats: `64e75fd0787597efcfab232ec78fb7557e488bf4` i `46e30a0ee580cc83ac0a1a08d478a12f41481295`. L'entrypoint s'ha tornat a iniciar al directori habitual, sense `TERRALAB_DATA_ROOT` ni `TERRALAB_STATE_ROOT`, utilitzant el punter de biblioteca de l'usuari. La instància verificada respon HTTP 200, amb títol `TerraLab3D · 46e30a0`, a `http://127.0.0.1:14398`. `main` i `origin/main` continuen a `cd816278483970dff98cecf7eb6f9eba8cc46054`.
