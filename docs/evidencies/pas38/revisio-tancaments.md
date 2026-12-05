# Revisió dels criteris de tancament

**Base:** `main` a `f246182`, amb M45 integrat. Canvis només documentals.

| Passos tancats per ajust d’abast | Resultat verificat | Què no bloqueja aquest lliurament |
|---|---|---|
| 5.1 | [Selector i biblioteca local](../pas5.1/biblioteca-profunditat/README.md), amb profunditat i fonts diferenciades. | Matriu fotomètrica ampliada al Pas 38; autorització de drets abans de qualsevol redistribució, que no s’inclou al lliurament. |
| 7.1-E | [Aurèola i contrast a ull nu](../pas7.1-e/validacio-aureola.md), activació per defecte i disc independent. | El diagnòstic radiomètric visible no és necessari per fer servir el control. Calibratge i GPU real al Pas 38. |
| 22.1 | [Contracte, oclusions i franges en lot](../pas22.1/README.md); [paritat de la consulta amb DEM real](../pas31.1/README.md). | La matriu combinada de selecció interactiva, dues cotes i commutació del DEM continua al Pas 38. |
| 31 | [Panell i rànquing nocturn](../pas31/README.md). | Banda, persistència i suggeridor segueixen com a funcionalitat al [Pas 31.2](../../tasques/pendent/pas31.2-planificador-observacio.md). |
| 32–33 | [Motor](../pas32/validacio-efemerides.md), [directori](../pas33/validacio-cercador.md) i [M45](../pas33/validacio-pleiades.md). | No cal un vídeo duplicat. L’auditoria d’accessibilitat i la matriu científica ampliada passen al Pas 38; el cens general d’ocultacions addicionals queda per madurar. |
| 34 | [Vista aïllada de discos sota demanda](../pas34/parella-geometria.webp). | Miniatures automàtiques i escena científica completa són una ampliació per madurar, no un recorregut disponible ara. |
| 35, 36 i 36.2 | [Eclipsis locals](../pas35/validacio-local.md), [fites per cos](../pas32/validacio-efemerides.md#fites-contrastades) i [trànsits i ocultacions](../pas36.2/validacio-transits-ocultacions.md). | Captures addicionals o vídeos redundants no són criteris de tancament. L’oracle topocèntric ampliat, DEM real i nuclis complets continuen al Pas 38. |

## Proves de la revisió

- 110 proves dirigides de backend, sense salts, amb OpenNGC i cinc nuclis SPICE verificats: `naif0012`, `pck00011`, `de440s`, `mar099s` i `sat441`. Inclouen franges, rànquing, catàleg, cerca automàtica, fites, discos, eclipsis, claror lunar i rutes SIMBAD/Gaia.
- Bateria i compilació del frontend aprovades. A Chromium han passat el directori amb OpenNGC, el cas M45, el rànquing nocturn amb centrat i el recorregut d’eclipsis locals.
- El recorregut de discos amb el mateix conjunt reduït arriba als trànsits, a l’ocultació de Saturn i al salt a la Lluna; en arrossegar el rellotge expira l’espera d’alineació de la càmera després del salt a les 20:00 UTC. No s’ha diagnosticat la causa ni es dona per passada la regressió del seguiment temporal.
- La repetició de «Llum lunar del cel» supera l’activació per defecte, la commutació, l’escena de Lluna baixa i l’amagat del Sol. No completa l’escenari final del 21/11/2026: l’altura calculada és 8,503°, fora de la tolerància de 0,1° respecte dels 8,73° que espera la prova. Cal fixar observador, altura i recursos equivalents abans de comparar aquella captura; no se n’ha establert la causa.
- Validador documental: 59 passos, zero incidències. Sense cicles de dependències i sense esborrar captures.

Continuen a l’ordre executable les capacitats encara no lliurades (per exemple planificador, plate solving i trànsits pel meridià). Els llums procedimentals del Pas 7.3 continuen suspesos, no completats.
