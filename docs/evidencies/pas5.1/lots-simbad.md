# Descàrrega SIMBAD per lots i magnitud màxima

Fita de l'1 de desembre de 2026 a `simbad_stars`, per ordre expressa del propietari. S'ha ampliat la biblioteca real de V ≤ 6,5 a V ≤ 8 a través del gestor de recursos de l'entrypoint oficial. Les mesures d'aquest informe corresponen al mode exclusiu SIMBAD d'aquell moment. L'aclariment posterior incorpora el [selector SIMBAD/Gaia/Combinat](selector-catalegs.md); no altera els lots adquirits ni les mesures conservades aquí.

## Resultat local

| Concepte | Resultat |
|---|---:|
| Registres anteriors conservats | 8.306 |
| Lot 6,5 < V ≤ 7,25 | 10.537 |
| Lot 7,25 < V ≤ 7,625 | 8.651 |
| Lot 7,625 < V ≤ 8 | 13.317 |
| Registres instal·lats fins a V ≤ 8 | 40.811 |
| Components exclosos al camp resident | 296 |
| Exclusions per qualitat o transitoris | 99 |
| Fonts residents SIMBAD | 40.416 |
| Fonts Gaia incorporades | 0 |
| Mida de l'índex local mesurada | 39.518.208 bytes |

El recompte instal·lat coincideix amb el recompte agregat independent de la [recerca de capacitat](capacitat-api-simbad.md). El snapshot anterior, de 804.443 bytes, es conserva. Les dades viuen sota `data/sky/simbad` de la biblioteca configurada; no s'han afegit al repositori ni a cap distribució. [Recomptes, consultes dels lots i checksums](lots-simbad-biblioteca.json).

## Comportament i contractes

**Gestionar capes → Espai Profund → Estrelles SIMBAD per magnitud** ofereix **Magnitud V màxima**, **Descarrega per lots**, **Pausar**, **Reprendre per lots**, **Cancel·lar** i l'eliminació explícita de la biblioteca. El valor inicial és 8; s'accepten nombres finits entre −27 i 100. No hi ha una descàrrega del Sol: SIMBAD exclou els cossos del Sistema Solar, que mantenen la seva capa pròpia.

La nova opció `magnitudeLimit` és opcional al missatge existent `request_resource_download`. Les altres fonts conserven el seu flux. L'identificador tècnic històric `sky.stars.simbad::johnson-v65` es manté per compatibilitat; la cobertura real consta a `manifestData.magnitudeLimit`, `requestedMagnitudeLimit` i `starCount`. La descripció i la fitxa ja no presenten aquesta variant com un tall fix de 6,5.

El gestor reutilitza el mateix propietari de tasques i snapshots. El client TAP envia consultes asíncrones identificades, amb una petició per segon com a màxim en aquest procés, espera progressiva i respecte de `Retry-After`. Les particions tenen menys de 20.000 files; es divideixen per magnitud i, si cal, per coordenades. Cada lot comprova `QUERY_STATUS`, recompte, identificadors d'origen, esquema científic i checksum. Els treballs remots es netegen en acabar o cancel·lar. No es fan consultes astronòmiques durant el render.

L'índex privat `catalog.sqlite` utilitza SQLite de la biblioteca estàndard, amb versió de format, transaccions, índexs per magnitud i posició, procedència, consultes i checkpoints. És una decisió local d'infraestructura per consultar i reprendre milions de candidats sense carregar un JSON únic. No canvia la direcció Python → escena neutral → bridge binari → Three.js persistent. El fingerprint deriva del snapshot inicial i dels lots verificats. La identitat dels registres inicials es conserva; els nous registres tenen una clau SIMBAD basada en l'OID del mirall consultat i conserven nom, àlies i referències. No s'ha certificat l'estabilitat d'aquests OID entre reconstruccions futures del servei.

Si una ampliació es pausa, falla o es cancel·la, la cobertura anterior continua activa. Els lots complets queden disponibles per a la represa. Només s'actualitza el límit publicat quan tota la selecció demanada és completa. Un límit inferior al ja instal·lat no elimina registres ni baixa dades de nou. Els sistemes i components es resolen també quan queden en lots diferents.

El general resident arriba fins a V ≤ 8 o fins al límit local si és inferior. La cobertura superior es consulta per camp des de l'índex local per a la profunditat instrumental, reutilitzant el coordinador i el bridge existents. Les operacions de filtratge, fusió i picking conserven la metadata i les identitats SIMBAD; entre dos registres SIMBAD no es deduplica una doble resolta únicament per proximitat.

## Proves i incidències

- `PYTHONPATH=backend/src python -m pytest -q backend/tests/test_simbad_step51.py backend/tests/test_simbad_batches.py backend/tests/test_observation_step19.py backend/tests/test_galactic_step10.py backend/tests/test_galactic_asset_variant.py`: **39 superades** a la bateria conjunta. Després dels ajustos espacials i de la nova prova de canvi d'objectiu durant una pausa, els dos fitxers SIMBAD s'han repetit: **14 superades**.
- Les set proves específiques de lots cobreixen particions adaptatives, represa sense repetir registres adquirits, increment fins a V=9, canvi de límit durant una pausa, publicació atòmica, límit inferior sense xarxa, checksum corrupte, recompte inconsistent, valors invàlids, sistemes entre lots, noms amb espais, RA 0/360, identitat i bandes en els recursos profunds i `Retry-After`. Els checkpoints descriuen caixes de magnitud i coordenades; en canviar l'objectiu també se'n resta la cobertura verificada, no només es comparen noms de lots.
- L'entrypoint `python -m terralab3d` ha compilat el frontend amb esbuild. `npm.cmd --prefix frontend run typecheck` va detectar errors nous de propietats opcionals i variant possiblement absent; s'han corregit. La repetició conserva únicament els onze errors previs d'atmosfera i GroundLights.
- `git diff --check` i les comprovacions sintàctiques dels scripts de navegador han passat. `python tools/validate_docs.py` i `python tools/check_doc_links.py` continuen informant de les 13 incidències documentals i els sis enllaços trencats previs dels passos 7.1/7.2, sense incidències als documents d'aquesta fita.
- `node frontend/src/tests/simbad_batches.browser.mjs URL docs/evidencies/pas5.1` va iniciar la descàrrega real des de la fitxa i va capturar-ne l'estat. El procés de navegador va fallar després amb un timeout del protocol CDP durant l'espera prolongada. La descàrrega del backend va acabar i els tres lots, els recomptes i la publicació s'han verificat separadament. No es declara superada aquesta primera execució del navegador.
- La prova ara fa comprovacions curtes al procés de test. `node frontend/src/tests/simbad_batches.browser.mjs URL docs/evidencies/pas5.1 --cached` ha passat amb les dades locals i sense una nova adquisició remota. Confirma la magnitud a la fitxa, els 40.811 registres instal·lats, les 40.416 fonts residents, SIMBAD exclusiu i el refresc de la metadata del gestor. [Resultat](lots-simbad-represa.json) · [Descàrrega real inicial](lots-simbad-descarrega.png) · [Gestor amb la biblioteca completa](lots-simbad-complet.png).
- `node frontend/src/tests/stellar_integrity.browser.mjs URL simbad-lots-v8 docs/evidencies/pas5.1`: **superada**. Cerca i picking de les vuit identitats d'Orió, senyal diferencial al framebuffer, inspecció, seguiment i recàrrega amb el mateix hash. [Mesures](simbad-lots-v8.json) · [Orió](simbad-lots-v8.png) · [Traçat](simbad-lots-v8-tracat.png) · [Inspector](simbad-lots-v8-inspeccio.png).

En la mostra de 60 frames d'Orió s'han mesurat P50 5,6 ms i P95 8,3 ms, 496 draw calls, 1.091.232 bytes del buffer general i 1.293.312 bytes d'atributs. La reconnexió ha trigat 1.655 ms. El hash verificat és `118ae9385916b5c0`. Aquestes mesures són una mostra del mateix escenari, no una garantia per a milions de fonts.

## Límits oberts

S'han adquirit i verificat dades reals fins a V ≤ 8. La profunditat local superior, la represa i la cancel·lació entre lots estan comprovades amb fixtures; no s'han descarregat V=10 ni milions de registres per homologar-los. Continuen pendents les proves de gran volum, l'estabilitat sostinguda, els controls científics oberts del Pas 5.1 i els drets de redistribució dels continguts individuals. El codi i les evidències es publiquen a la branca; la base de dades es manté local. Les atribucions són al [README principal](../../../README.md).
