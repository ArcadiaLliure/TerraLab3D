# Capacitat `imaging` — simulació fotogràfica

## 1. Propòsit

Modelar sensor, ISO, exposició, saturació, senyal, soroll, traces i previsualització científica de captura.

## 2. Pertinença arquitectònica

**Model / Domini científic.** El paquet conté dades pures, invariants, contractes de càlcul i serveis de domini. No conté accés a fitxers, xarxa, threads, UI ni Three.js.

## 3. Entrades i sortides

- **Entrades:** Instrument, sensor, exposició, fotometria, atmosfera i moviment celeste.
- **Sortides:** Paràmetres de captura, SNR, saturació i efectes de llarga exposició.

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
| `ImagingSession` | Agregat | Configuració de captura | Esquelet |
| `ImagingSignalCalculator` | Protocol científic | Senyal, soroll i saturació | Esquelet |
| `ExposurePreviewModel` | Servei | Paràmetres de previsualització | Esquelet |
| `ReferenceCameraModel` | Càlcul pur | Exposició única V, SNR, límit, guany i PSF de referència | Connectat amb `ObservationCoordinator` i verificat; [evidència](../../../../../docs/evidencies/pas5.1/camera-fotografia/README.md) |
| `PhotographicLimitingMagnitudeModelV1` | Càlcul pur històric | Oracle empíric anterior, preservat per a regressió | Verificat amb vectors dorats; ja no governa la càmera |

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
| `TerraLab/widgets/telescope_scope_mode.py; controls de scope` | `ISO/exposició i enquadrament` | Lògica i comportament actuals | Regles científiques, invariants, fixtures i semàntica útils | Qt, QPainter, diccionaris sense tipus, threads o I/O que no pertanyin al domini | Aïllar, tipar i caracteritzar abans de traslladar | `backend/src/terralab3d/domain/imaging` | `EXTRACT` |
| `TerraLab/visual_magnitude_engine.py; TerraLab/physical_math.py` | `guany i magnitud instrumental` | Lògica i comportament actuals | Regles científiques, invariants, fixtures i semàntica útils | Qt, QPainter, diccionaris sense tipus, threads o I/O que no pertanyin al domini | Aïllar, tipar i caracteritzar abans de traslladar | `backend/src/terralab3d/domain/imaging` | `EXTRACT` |

Cap fila autoritza copiar un fitxer complet. Primer s’ha de separar ciència, coordinació, I/O i presentació; després s’ha de comparar el resultat amb fixtures de TerraLab.
