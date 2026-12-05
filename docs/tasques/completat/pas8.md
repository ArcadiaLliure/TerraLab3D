# Pas 8 — Sol, Lluna i planetes amb posicions i aparença reals

> **Estat:** completat. **Estat funcional:** observable. **Origen:** planificat. **Abast vigent:** sol, lluna i planetes amb posicions i aparença reals implementat, verificat i observable en el repositori.

## Descripció funcional

L’escena mostra Sol, Lluna i planetes en posicions topocèntriques, amb diàmetre aparent, fase, magnitud i toggles equivalents a TerraLab.

En arrossegar l'hora, la il·luminació de la Lluna i els planetes usa les posicions topocèntriques del Sol i de cada cos a l'instant previsualitzat. La direcció cos–Sol es reconstrueix de les posicions del mateix paquet, sense repetir el càlcul d'efemèrides. La previsualització no canvia la rotació de la textura lunar. En deixar anar, l'estat definitiu recupera els vectors i l'orientació calculats pel servidor. [Regressió de la fase durant l'arrossegament](../../evidencies/pas8/fase-durant-arrossegament.md).

## Fonts a consultar

- `TerraLab/astro/engine.py`
- `TerraLab/astro/ephemeris_coordinator.py`
- `TerraLab/scene/plans/bodies.py` si existeix al checkout
- `TerraLab/runtime/offscreen_renderer.py` — ruta actual de cossos
- `TerraLab/data/layer_manager.py` — sistema solar i fills

## Objectiu

Completar aquesta vertical funcional de punta a punta, mantenint la separació de responsabilitats i sense anticipar funcionalitats posteriors que no siguin imprescindibles.

## Dependències

**Depèn de:**
- [Pas 1 — Entorn 3D executable, càmera 360° i bridge Python ↔ Three.js](pas1.md)
- [Pas 3 — Rellotge de simulació, temps sideral i moviment visible](pas3.md)

**En depenen:**
- [Pas 8.5 — Superfície lunar LRO/LOLA, orientació i libració](pas8.5.md)
- [Pas 8.6 — Planetes, anells i satèl·lits naturals](pas8.6.md)
- [Pas 9 — Eclipsis, ocultacions, separacions i trajectòries](pas9.md)
- [Pas 38 — Homologació final, recuperació i rendiment](../pendent/pas38-homologacio-final.md)

## Codi existent a reutilitzar

- **Repositori actual:** Models, coordinadors i renderers Three.js del repositori.
- **Projectes de referència autoritzats:** TerraLab (commit `1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`).

## Flux tècnic

Integració domini Python → bridge de missatges/binari → escena Three.js persistent.

## Errors, cancel·lació i recursos

Gestió de recursos amb `dispose()`, cancel·lació cooperativa i degradació controlada en cas d'absència de dades.

## Tasques

- [ ] Definir IDs i tipus de cos per Sol, Lluna i planetes.
- [ ] Implementar o adaptar un port d’efemèrides autoritatiu.
- [ ] Traslladar posició geocèntrica/topocèntrica, distància i coordenades aparents al domini.
- [ ] Implementar diàmetre angular, fase il·luminada i magnitud aparent.
- [ ] Crear entitats Three.js persistents amb transforms i materials compartits.
- [ ] Representar la Lluna amb terminador o paràmetres de fase coherents.
- [ ] Implementar toggles de sistema solar, Sol/Lluna i planetes.
- [ ] Aplicar oclusió sota l’horitzó pla actual i preparar la futura oclusió DEM.
- [ ] Implementar actualització per tick sense recrear geometria o textures.
- [ ] Mostrar informació bàsica del cos al HUD de diagnòstic.
- [ ] Definir fallback explícit quan falta l’efemèride principal.
- [ ] Verificar si hi ha suport executable de satèl·lits al checkout local; no inventar-lo si només apareix documentat.
- [ ] Comparar posicions, fases, mides i magnituds amb TerraLab.

## Criteri de sortida

Els cossos apareixen i es mouen correctament amb temps i ubicació; les fases i mides són visibles; no hi ha càlculs d’efemèrides al frontend.

## Proves i evidències obligatòries

- [ ] Fixtures per Sol, Lluna i cada planeta.
- [ ] Captures de diverses fases lunars.
- [ ] Comparació angular amb TerraLab dins tolerància.
- [ ] Mesura de deltes per tick.

## Fora d'abast

La superfície lunar especialitzada arriba al Pas 8.5; planetes texturitzats, orientació física, anells i satèl·lits naturals arriben al Pas 8.6; eclipsis, contactes i trajectòries topocèntriques detallades arriben al Pas 9.

## Instrucció per a Codex

Pas 8 completat amb èxit. Consultar el següent pas assenyalat a `docs/README.md`.

## Treball pendent

Cap després del criteri de sortida.

## Annex: Validació científica i de rendiment

Data de validació: 2026-08-08. Plataforma: Windows, Python 3.13, Skyfield 1.55 i Three.js 0.179.0.

### Efemèride reproduïble

- Kernel: `de421.bsp`, resolt des de la biblioteca de dades gestionada (`data/sky/solar-system/de421.bsp`).
- SHA-256: `a20a7139da04cbc462454634918e9a9ca69127044e2cc9d4f9c16e238d2deedc`.
- Rang validat: 1899-07-28 — 2053-10-08.
- Dependències fixades: `skyfield==1.55`, `skyfield-data==7.0.0`.
- La càrrega usa exclusivament un fitxer local; no hi ha cap descàrrega en execució ni durant els tests.

Les fixtures offline provenen de NASA/JPL Horizons API 1.2 per a `2024-01-01T00:00:00Z`, latitud 41.189795°, longitud 1.210058° i elevació 0 m. Les toleràncies declarades són: separació equatorial i horitzontal menor de 0,01°, distància relativa `5e-5`, fase ±0,02° i magnitud ±0,08.

La comparació executable amb TerraLab `main` (`1fbcf088a0bfc1f832fc0f2a8ba2808e3e783a7d`) i les mateixes entrades va donar 0° de diferència Alt/Az per a Sol, Lluna i Mercury–Neptune. Els radis de Sol i Lluna difereixen 0,00000303° i 0,00000233° respectivament perquè TerraLab usa `atan(radius/distance)` i TerraLab3D usa el radi esfèric `asin(radius/distance)`.

### Mètriques

Benchmark calent de 120 snapshots consecutius amb els nou cossos:

| Mètrica | Resultat |
|---|---:|
| `ephemeris_compute_ms_p50` | 16,253 ms |
| `ephemeris_compute_ms_p95` | 19,478 ms |
| `solar_system_bridge_bytes` | 5.110 B en la prova integrada |
| `frame_ms_p50` | 6,94 ms |
| `frame_ms_p95` | 6,96 ms |
| `solar_system_entity_build_count` | 9 |
| `solar_system_material_build_count` | 9 |

Les mètriques de frame corresponen a una finestra estable de 600 frames d'una execució real de `python -m terralab3d`. Els comptadors d'entitats i materials es van mantenir en 9 després de 100 snapshots de test i durant l'execució real.

Prova integrada de concurrència i transport:

- 100 missatges de càmera amb el temps pausat: 0 snapshots solars i 0 bytes Gaia.
- 200 `camera_pose_changed` repartits entre walk i flight, amb el temps pausat: delta de requests 0, 0 snapshots solars i 0 bytes Gaia.
- Ràfega de 25 instants: 1 snapshot publicat, corresponent a l'últim instant (`2024-01-01T00:00:24Z`).
- Mètriques del coordinador en la ràfega: 30 requests totals, 23 coalescències i 1 resultat stale descartat.
- Durant la ràfega, el canvi d'observador i el canvi només atmosfèric: 0 bytes Gaia.
- El canvi d'observador va incrementar `observerGeneration` d'1 a 2; els moviments walk/flight/càmera no el modifiquen.
- El tancament integrat va completar el lifecycle del coordinador, kernel, WebSocket i servidor.

### Verificacions

- `python -m pytest backend/tests -q`: 16 tests passats.
- Tests frontend: 69 de grid, 18 de navegació i 28 del sistema solar, tots passats.
- `tsc --noEmit`, build esbuild i validador d'esquelet: sense errors.
- El navegador de revisió automatitzada no estava disponible en la sessió; l'aplicació sí que es va executar en el navegador del sistema i va reportar frames WebGL i telemetria, però no es conserva una inspecció visual/captura automatitzada.

Fonts de les dades: [NASA/JPL Horizons](https://ssd-api.jpl.nasa.gov/doc/horizons.html), [Skyfield](https://rhodesmill.org/skyfield/api.html) i [skyfield-data](https://pypi.org/project/skyfield-data/).
