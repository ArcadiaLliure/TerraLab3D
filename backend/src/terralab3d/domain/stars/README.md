# Capacitat `stars` — estrelles i catàleg Gaia

## 1. Propòsit

Modelar registres estel·lars, consultes espacials, selecció científica, atributs fotomètrics i recursos persistents.

El color vigent es calcula a `stellar_color.py`: continu de Planck equivalent per BP−RP, Ballesteros per B−V, integral XYZ i sRGB/D65. `photometry.visual_values` conserva bandes, prioritat de color i magnituds; `calculations.bp_rp_to_rgb_uint8` consulta una LUT espectral immutable. És una aproximació de cromaticitat, no Teff ni un sensor comercial. [Oracle, fonts i límits](../../../../../docs/evidencies/pas19.1/color/README.md).

## 2. Pertinença arquitectònica

**Model / Domini científic.** El paquet conté dades pures, invariants, contractes de càlcul i serveis de domini. No conté accés a fitxers, xarxa, threads, UI ni Three.js.

## 3. Entrades i sortides

- **Entrades:** Catàleg Gaia/mode de reserva, observador, temps, magnitud límit i instrument.
- **Sortides:** Seleccions tipades i descriptors de buffers persistents.

## 4. Dependències permeses

- `terralab3d.domain.science`, tipus geomètrics i identificadors forts.
- Altres paquets de domini només quan la dependència científica sigui explícita i acíclica.
- Biblioteca estàndard i, en la implementació futura, biblioteques numèriques encapsulades darrere contractes.

## 5. Dependències prohibides

- Qt, QPainter, DOM, navegador, WebEngine, Three.js i WebGL.
- Adaptadors concrets, HTTP, sistema de fitxers, configuració global i executors.
- Components de l’escena, shaders i decisions de presentació.

## 6. Classes i contractes previstos

| Element | Tipus | Responsabilitat | Estat |
|---|---|---|---|
| `StarRecord` | Entitat | Registre científic d’estrella | Esquelet |
| `StarCatalogQuery` | DTO | Consulta de cel complet o con | Esquelet |
| `StarVisibilityCalculator` | Protocol científic | Selecció per magnitud i extinció | Esquelet |
| `StarResourceBuilder` | Servei | Descriptors de buffers persistents | Esquelet |

El paquet separa `models.py` (tipus i invariants), `calculations.py` (algoritmes científics purs) i `services.py` (composició de regles de domini).

## 7. TODO

- [ ] Definir unitats, dominis, convencions, època de referència i toleràncies de cada valor públic.
- [ ] Caracteritzar numèricament el comportament equivalent de TerraLab amb casos reproduïbles.
- [ ] Implementar els càlculs purs sense I/O, estat global ni dependències gràfiques.
- [ ] Afegir proves de propietats, casos límit i regressió numèrica.
- [ ] Definir quins resultats són estàtics, ocasionals, per tick o per frame.
- [ ] Connectar el servei de domini amb un cas d’ús d’aplicació tipat.
- [ ] Definir els recursos o deltes mínims que l’aplicació haurà de publicar.
- [ ] Validar que moure la càmera no torna a executar aquest paquet excepte quan sigui científicament necessari.

## 8. Migració des de TerraLab

| Origen a TerraLab | Símbol actual | Responsabilitat actual | Part reutilitzable | Part que no s’ha de copiar | Transformació necessària | Destí a TerraLab3D | Estratègia |
|---|---|---|---|---|---|---|---|
| `TerraLab/data/star_data_coordinator.py` | `tiles Gaia, consultes de con i cancel·lació` | Lògica i comportament actuals | Regles científiques, invariants, fixtures i semàntica útils | Qt, QPainter, diccionaris sense tipus, threads o I/O que no pertanyin al domini | Aïllar, tipar i caracteritzar abans de traslladar | `backend/src/terralab3d/domain/stars` | `EXTRACT` |
| `TerraLab/data/catalogs/star_catalog.py` | `càrrega i BP-RP a color` | Lògica i comportament actuals | Regles científiques, invariants, fixtures i semàntica útils | Qt, QPainter, diccionaris sense tipus, threads o I/O que no pertanyin al domini | Aïllar, tipar i caracteritzar abans de traslladar | `backend/src/terralab3d/domain/stars` | `EXTRACT` |
| `TerraLab/render/stars_renderer.py` | `regles visuals i fotomètriques` | Lògica i comportament actuals | Regles científiques, invariants, fixtures i semàntica útils | Qt, QPainter, diccionaris sense tipus, threads o I/O que no pertanyin al domini | Aïllar, tipar i caracteritzar abans de traslladar | `backend/src/terralab3d/domain/stars` | `EXTRACT` |

Cap fila autoritza copiar un fitxer complet. Primer s’ha de separar ciència, coordinació, I/O i presentació; després s’ha de comparar el resultat amb fixtures de TerraLab.
