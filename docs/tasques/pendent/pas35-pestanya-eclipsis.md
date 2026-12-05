# Pas 35 — Pestanya d'eclipsis

> **Estat:** parcial. **Estat funcional:** parcial. **Origen:** planificat. **Abast vigent:** pestanya d'eclipsis, integració observable i persistència associada.

**A `best_today` (parcial):** **Propers eclipsis** mostra fins a cinc eclipsis verificats des del lloc d'observació. **Més…** obre la pestanya **Eclipsis** d'**Explora el cel**, amb fins a cinc anys per consulta i filtres de dates, solar/lunar i classificació. Cal desmarcar **Vista local** per consultar totes les prediccions mundials de NASA/GSFC (452 registres, 2001–2100, disponibles sense connexió). Sense els recursos necessaris no s'inventa la visibilitat. L'homologació amb DEM real i el vídeo continuen pendents.

## Descripció funcional

El resum i el directori local descarten aproximacions sense un eclipsi real i eclipsis sota l'horitzó astronòmic. La classificació i el filtre locals descriuen la geometria, no canvien pel relleu. Si el relleu tapa la totalitat d'un eclipsi local, es mostra com a **Total** amb un avís de visibilitat. Si es veu una fase parcial, es pot saltar al tram visible; una targeta completament tapada no activa la navegació. El directori mundial conserva el màxim i el tipus mundials com a referència, distingeix «no hi ha eclipsi des d'aquí», «sota l'horitzó» i «visibilitat no verificada» i no permet saltar des d'una targeta sense tram visible.

La targeta mostra la durada geomètrica completa (C1–C4 solar, P1–P4 lunar), la durada de la totalitat quan es produeix (C2–C3 o U2–U3) i la fracció de superfície del disc coberta al màxim. El percentatge és d'àrea i no la magnitud del catàleg. El relleu no escurça les durades ni canvia el percentatge. Les miniatures són esquemes del màxim local: solapament dels discos o de l'ombra, i corona il·lustrativa només en la totalitat solar amb un to més càlid prop de l'horitzó. Sense circumstàncies locals no es mostren xifres ni aspectes no calculats.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle autoritzat de comportament.

- [Catàleg solar de NASA/GSFC](https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html) i [catàleg lunar de NASA/GSFC](https://eclipse.gsfc.nasa.gov/LEcat5/LE2001-2100.html): consultats i incorporats amb atribució a [THIRD-PARTY](../../../THIRD-PARTY.md).

- [ServiAstro (UB): eclipsi del 12 d'agost de 2026](https://serviastro.ub.edu/fenomens/eclipsi-de-sol/eclipsi-total-de-sol-12-dagost-de-2026): consultat i contrastat amb la predicció local i els contactes de Tarragona.

Decisions tancades de referència:
- Aquest pas no reimplementa ni bifurca la geometria del pas 9.
- La consulta sempre declara rang temporal, observador i filtre «vista local» o «catàleg mundial».
- Cada fila mostra solar/lunar, total/parcial/anular quan apliqui, instant clau, fases disponibles i visibilitat local.
- Una pulsació a la targeta actualitza el rellotge global una sola vegada i centra l'astre corresponent a la data de la millor fase visible, no al màxim mundial.
- La targeta pot mostrar un avatar SVG geomètric sense el pas 34. La previsualització interactiva opcional reutilitza el pas 34.

## Objectiu

Completar la vertical de «pestanya d'eclipsis» de punta a punta, mantenint la separació de responsabilitats, contractes tipats i integració amb el renderer Three.js sense anticipar capacitats posteriors.

## Dependències

**Depèn de:**
- [Pas 9 — Eclipsis, ocultacions, separacions i trajectòries](../completat/pas9.md)
- [Pas 22 — Trajectòries i visibilitat](../completat/pas22-trajectories-visibilitat.md)
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md)
- [Pas 34 — Miniatures i animacions d'efemèrides](pas34-previsualitzacions-efemerides.md)

**En depenen:**
- [Pas 38 — Homologació final, recuperació i rendiment](pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** - Domini: [`eclipses/models.py`](../../../backend/src/terralab3d/domain/eclipses/models.py), [`eclipses/calculations.py`](../../../backend/src/terralab3d/domain/eclipses/calculations.py) i [`eclipses/services.py`](../../../backend/src/terralab3d/domain/eclipses/services.py).
- Aplicació: [`astronomical_events.py`](../../../backend/src/terralab3d/application/astronomical_events.py) i [`ports/astronomical_events.py`](../../../backend/src/terralab3d/application/ports/astronomical_events.py).
- UI/contracts: [`SearchPanel.ts`](../../../frontend/src/view/ui/panels/SearchPanel.ts), [`SearchWidget.ts`](../../../frontend/src/view/ui/components/SearchWidget.ts) i [`astronomical_event_contracts.ts`](../../../frontend/src/contracts/astronomical_event_contracts.ts).
- Proves: [`test_astronomical_events_step9.py`](../../../backend/tests/test_astronomical_events_step9.py) i [`astronomical_events_step9.test.ts`](../../../frontend/src/tests/astronomical_events_step9.test.ts).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Catàleg mundial → candidats → geometria local i contactes refinats del pas 9 → verificació de l'horitzó del pas 22 abans de paginar → tram visible → salt al rellotge global. Es comprova la part solapada dels discos en un eclipsi solar i el limbe de la Lluna en un eclipsi lunar. El mostreig del relleu es fa cada 30 s com a màxim, inclosos contactes i punts intermedis de cada fase, i es refinen les transicions detectades. Les obertures de menys de 30 s que no coincideixen amb cap mostra poden passar desapercebudes.

## Errors, cancel·lació i recursos

- Canviar rang, filtre o ubicació cancel·la la consulta anterior i descarta respostes tardanes.
- Kernel absent o error de càlcul es mostra com a error de recurs/càlcul, no com una llista buida.
- Les miniatures es cancel·len/disposen segons el pas 34; la resta de la pestanya no depèn d'elles.

## Tasques

- [x] El pas 9 cerca i refina eclipsis solars/lunars amb SPICE.
- [x] El pas 33 defineix el contenidor multipestanya i l'acció atòmica “anar a la data”.
- [x] Afegir tab, estat propi, presets de rang i filtres solar/lunar/visibilitat.
- [x] Adaptar els resultats del pas 9 al view-model del cercador sense perdre fases ni procedència.
- [x] Calcular l'indicador de visibilitat local reutilitzant observador i horitzó existents.
- [x] Connectar consulta paginada/cancel·lable i acció “anar a la data”.
- [x] Incorporar miniatura només si el pas 34 és disponible, amb placeholder estable en cas contrari.
- [x] Afegir buits, errors de kernel i rang sense resultats com a estats diferenciats.

## Criteri de sortida

La pestanya llista i filtra eclipsis verificats pel motor existent, diferencia absència de resultats i error, i situa rellotge/escena exactament a l'instant seleccionat.

## Proves i evidències obligatòries

- [x] Regressions SPICE amb els casos de Tarragona, Barcelona i el Priorat, incloent-hi una carena sintètica i un sector sense cobertura.
- [ ] Homologar els casos amb DEM real i tots els nuclis.
- [x] Verificar límits del rang del catàleg i manca de cobertura. [Proves del directori](../../../backend/tests/test_eclipse_directory.py).
- [ ] Verificar de punta a punta rang buit, rang invàlid, canvi ràpid d'observador i error de nucli.
- [x] A Chromium, clicar l’eclipsi local fixa l’hora indicada i centra el Sol. El registre no visible no permet navegar.
- [x] Comparar la regressió del pas 9 amb el mateix conjunt reduït de nuclis a la base i amb la correcció. [Resultat i limitacions](../../evidencies/pas35/validacio-local.md).
- [x] Llista d'un període conegut contrastada amb fixtures/font autoritativa.
- [x] Captures a Chromium dels filtres visible/tots i dels casos solar i lunar. [Evidència i reproducció](../../evidencies/pas35/validacio-local.md).
- [ ] Vídeo d'“anar a la data”.
- [ ] Repetir la suite científica del pas 9 amb tots els recursos necessaris, incloent-hi el marc terrestre i LOLA.

## Fora d'abast

Modificar el càlcul geomètric d'eclipsis o fer una animació especial diferent del pas 34.

## Instrucció per a Codex

Afegeix la tercera pestanya sobre el cercador del pas 33 i consumeix directament el motor del pas 9. No reimplementis SPICE; concentra't en consulta, visibilitat, estats UI i salt atòmic al temps.

## Treball pendent

- [ ] Completar totes les tasques i evidències d'aquest pas abans de tancar el criteri de sortida.
