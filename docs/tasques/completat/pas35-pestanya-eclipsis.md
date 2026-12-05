# Pas 35 — Pestanya d'eclipsis

> **Estat:** completat per ajust d’abast. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** Directori solar i lunar local amb contacte, durada, àrea, avatar i catàleg mundial opcional.

## Descripció funcional

El resum i el directori mostren circumstàncies locals SPICE, contactes, durades i percentatge cobert. La classe local és independent de l’oclusió pel relleu. En mode mundial es consulta el cens NASA del 2001 al 2100 en finestres de fins a cinc anys.

## Fonts a consultar

- [TerraLab al commit auditat `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`](https://github.com/ArcadiaLliure/TerraLab/tree/1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d): oracle autoritzat de comportament.

- [Catàleg solar de NASA/GSFC](https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html) i [catàleg lunar de NASA/GSFC](https://eclipse.gsfc.nasa.gov/LEcat5/LE2001-2100.html): consultats i incorporats amb atribució a [THIRD-PARTY](../../../THIRD-PARTY.md).

- [ServiAstro (UB): eclipsi del 12 d'agost de 2026](https://serviastro.ub.edu/fenomens/eclipsi-de-sol/eclipsi-total-de-sol-12-dagost-de-2026): consultat i contrastat amb la predicció local i els contactes de Tarragona.

## Objectiu

El directori diferencia predicció mundial i geometria local. Una carena no canvia la classe física d’un eclipsi total: s’indica la visibilitat real i només es navega a una fase visible. Les targetes donen les durades, el percentatge cobert i l’avatar local.

## Dependències

**Depèn de:**
- [Pas 9 — Eclipsis, ocultacions, separacions i trajectòries](../completat/pas9.md)
- [Pas 22 — Trajectòries i visibilitat](../completat/pas22-trajectories-visibilitat.md)
- [Pas 33 — Cercador d'objectes i efemèrides](pas33-cercador-objectes-efemerides.md)
- [Pas 34 — Miniatures i animacions d'efemèrides](pas34-previsualitzacions-efemerides.md)

**En depenen:**
- [Pas 38 — Homologació final, recuperació i rendiment](../pendent/pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** - Domini: [`eclipses/models.py`](../../../backend/src/terralab3d/domain/eclipses/models.py), [`eclipses/calculations.py`](../../../backend/src/terralab3d/domain/eclipses/calculations.py) i [`eclipses/services.py`](../../../backend/src/terralab3d/domain/eclipses/services.py).
- Aplicació: [`astronomical_events.py`](../../../backend/src/terralab3d/application/astronomical_events.py) i [`ports/astronomical_events.py`](../../../backend/src/terralab3d/application/ports/astronomical_events.py).
- UI/contracts: [`SearchPanel.ts`](../../../frontend/src/view/ui/panels/SearchPanel.ts), [`SearchWidget.ts`](../../../frontend/src/view/ui/components/SearchWidget.ts) i [`astronomical_event_contracts.ts`](../../../frontend/src/contracts/astronomical_event_contracts.ts).
- Proves: [`test_astronomical_events_step9.py`](../../../backend/tests/test_astronomical_events_step9.py) i [`astronomical_events_step9.test.ts`](../../../frontend/src/tests/astronomical_events_step9.test.ts).
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Cens NASA → circumstàncies locals SPICE → intersecció de fases amb l’horitzó → classificació, detalls i acció de la targeta.

## Errors, cancel·lació i recursos

- Canviar rang, filtre o ubicació cancel·la la consulta anterior i descarta respostes tardanes.
- Kernel absent o error de càlcul es mostra com a error de recurs/càlcul, no com una llista buida.
- Les miniatures es cancel·len/disposen segons el pas 34; la resta de la pestanya no depèn d'elles.

## Tasques

- [x] Calcular geometria, durades i contactes locals amb SPICE i separar la visibilitat per relleu.
- [x] Mostrar els pròxims eclipsis, avatar total/parcial i consulta mundial opcional.

## Criteri de sortida

El directori diferencia predicció mundial i geometria local. Una carena no canvia la classe física d’un eclipsi total: s’indica la visibilitat real i només es navega a una fase visible. Les targetes donen les durades, el percentatge cobert i l’avatar local.

## Proves i evidències obligatòries

- [x] Verificar el 12-08-2026 a Tarragona i Barcelona, i la classificació total amb carena. [Validació local i mundial](../../evidencies/pas35/validacio-local.md).
- [x] Comprovar catàleg, contacte, durades, avatar i navegació a una fase visible amb [les proves dirigides](../../../backend/tests/test_eclipse_directory.py) i [Chromium](../../../frontend/src/tests/local_eclipses.browser.mjs).

## Fora d'abast

El vídeo no és necessari: les captures i el recorregut automatitzat ja documenten el salt. Homologació amb DEM real, ITRF93/LOLA i conjunt complet de nuclis, així com la matriu end-to-end d’errors i canvis de lloc, al [Pas 38](../pendent/pas38-homologacio-final.md).

## Instrucció per a Codex

Conserva el criteri de sortida i executa les regressions en tocar aquesta vertical. No incorporis les ampliacions fora d’abast com si fossin part del lliurament actual.

## Treball pendent

Cap dins l’abast tancat. Vegeu «Fora d’abast» per al destí de les ampliacions i de l’homologació.
