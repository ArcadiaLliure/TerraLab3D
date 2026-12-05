# Dispersió cromàtica lunar: cel serè i bruma

## Què ha canviat

La [primera correcció](validacio-aureola-baixa.md) només reduïa el nucli. Ara no hi ha cap nucli afegit ni vel gris fix: el perfil lunar surt de la suma de Rayleigh (molecular, difusa) i Henyey–Greenstein (aerosols, més direccional). Cada component té una funció angular normalitzada. La brillantor relativa es deriva de la magnitud V integrada de la Lluna i de la radiància de referència per estereoradiant. Els dos trams del raig s’atenuen amb Beer–Lambert abans i després de dispersar-se, amb masses d’aire de Kasten–Young. El càlcul conserva el límit regular quan les dues columnes coincideixen i no extrapola cap singularitat al limbe.

L’extinció molecular i la d’aerosols provenen de les mateixes profunditats òptiques RGB que utilitza el disc. Només s’aplica la transmissió directa a la llum reflectida pel disc, que continua opac i amb la mateixa mida. El cel atmosfèric i la contribució afegida davant del disc comparteixen RGB lineal; les estrelles i el selector utilitzen el canal V aproximat (verd). El control «Llum lunar del cel» continua regulant només la llum dispersada i el contrast estel·lar. L’adaptació visual usa una referència difusa al zenit, no el màxim direccional. La claror artificial, el Bortle i la llum directa del terreny no intervenen en el càlcul d’aerosols.

Fonts consultades: [Winkler (2022), §2.2 i §5](https://arxiv.org/html/2205.07773) per a la transferència i les funcions angulars. S’adopta una dispersió simple, amb `g=0,55` dins del rang típic citat a l’article, i albedo simple d’aerosol `0,9` com a aproximació fixa; **no** es reprodueix l’ajust de Sutherland ni la dispersió múltiple. El mostreig RGB en tres longituds d’ona i l’espectre lunar incident neutre no són una calibració espectral. «Bruma» aquí vol dir més profunditat òptica d’aerosols, no boira de volum, núvols ni meteorologia en directe.

## Prova de navegador

Chromium/SwiftShader, ull nu, DE440s/LSK/PCK i orientació lunar DE421. Priorat 41,2124033° N, 0,80727217° E, alçada efectiva reproduïda, sense el DEM original, VIIRS ni els recursos LRO/LOLA locals. Cas baix 25/11/2026 18:05:08 UTC, altura 8,934°; cas alt 24/12/2026 00:00:00 UTC, altura 75,836°. Entre perfils serè (`turbidity=2,5`) i bruma (`turbidity=6`) es conserven instant, fase, posició, camp visual i funció d’exposició; l’adaptació del model respon al canvi del fons. La càrrega d’aerosols s’injecta al compositor de prova, no s’ha afegit cap selector a la interfície ni s’infereix del Bortle.

| Mesura de pantalla | PR anterior, serè | Ara, serè | Ara, bruma |
| --- | ---: | ---: | ---: |
| Lluna baixa: claror afegida a 2° (verd sRGB) | +45 | +19 | +14 |
| Lluna baixa: claror afegida a 15° (verd sRGB) | +13 | +16 | +12 |
| Lluna baixa: contrast disc–fons a 0,6° | 67 | 74 | 33 |
| Lluna alta: claror afegida a 2° (verd sRGB) | +50 | +16 | +24 |
| Lluna alta: contrast disc–fons a 0,6° | 136 | 166 | 144 |

Valors de pantalla en nivells de 8 bits, no fotometria. El disc baix serè conserva 74 dels 81 nivells de contrast que tindria amb el canal lunar desactivat. A 2°, el fons baix passa de gris `[67,67,67]` a `[44,41,35]` en serè i `[42,36,29]` amb bruma. A aquesta altura, amb més aerosols la llum ha de travessar més columna i arriba menys intensa, encara que la dispersió sigui més direccional. No s’ha fet fosc tot el cel per dissimular el problema: el fons a 15° guanya 3 nivells en l’escena baixa serena.

![Lluna baixa, cel serè](dispersio-baixa-sere.webp)

![Lluna baixa, més aerosols](dispersio-baixa-bruma.webp)

![Lluna alta, cel serè](dispersio-alta-sere.webp)

![Lluna alta, més aerosols](dispersio-alta-bruma.webp)

### Reproducció

Per al perfil serè n’hi ha prou amb l’arrencada habitual. Per validar bruma amb els mateixos recursos, arrenqueu el servidor de prova amb el compositor injectat (sense canviar la configuració de l’aplicació):

```bash
PYTHONPATH=backend/src TERRALAB3D_NO_BROWSER=1 python - <<'PY'
from terralab3d import __main__ as app
from terralab3d.domain.atmosphere.models import AtmosphereState
from terralab3d.domain.sky_background.sky_environment import SkyEnvironmentComposer
app.SkyEnvironmentComposer = lambda: SkyEnvironmentComposer(AtmosphereState(turbidity=6))
app.main()
PY
```

[Prova cromàtica en Chromium](../../../frontend/src/tests/lunar_low_aureole.browser.mjs): `TERRALAB_LUNAR_TEST_URL`, `CHROME_BIN` i `TERRALAB_TEST_TURBIDITY=6` en la prova de bruma. `TERRALAB_LUNAR_EVIDENCE_DIR` desa captures. [Prova general de control i terreny](../../../frontend/src/tests/lunar_sky.browser.mjs) amb el perfil serè. [Proves de normalització i quadratura](../../../backend/tests/test_lunar_sky_brightness.py): comproven les funcions angulars sobre l’esfera i la integral dels dos trams contra una integració numèrica independent.
