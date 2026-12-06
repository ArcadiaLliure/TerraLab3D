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
