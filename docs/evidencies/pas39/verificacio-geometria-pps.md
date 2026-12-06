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
