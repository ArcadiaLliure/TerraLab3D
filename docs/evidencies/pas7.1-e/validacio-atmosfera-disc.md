# Disc lunar: validació de la composició atmosfèrica

**Base de comparació:** [`974e0eb`](https://github.com/ArcadiaLliure/TerraLab3D/tree/974e0eba32fa3cad0934a28f8a7cdba36c1d45b6), abans del tractament unificat. **Abast:** ull nu amb atmosfera terrestre aproximada. No és una calibració d'extinció local.

![Comparativa de dia, de crepuscle i de nit a 45°, 10° i 2°, abans i després](disc-dia-crepuscle-nit.webp)

![Comparativa amb més terbolesa, sense atmosfera i en les dues geometries d'eclipsi, abans i després](disc-aerosols-i-eclipsis.webp)

## Condicions reproduïbles

Chromium amb SwiftShader, 320 × 320, 1,25° de camp vertical, exposició de render 1 i sortida sRGB. Les parelles mantenen la mateixa fase (quart, llevat dels eclipsis), orientació, paleta, textura, posició relativa, hora solar del cas (altures +28°, −5°, −30°), controls, resolució i exposició. Escena controlada: la geometria i l'estat atmosfèric són entrades explícites, no una efemèride atribuïda a un lloc o una data. L'eclipsi solar prova el disc ocultant una fotosfera sintètica, no la fotometria de la corona. Les imatges són captures del WebGL real, reduïdes a les mateixes dimensions sense retocar tons.

La textura d'albedo de prova és el LROC de la NASA, 2048 × 1024 a partir del [TIFF del CGI Moon Kit](https://svs.gsfc.nasa.gov/4720/) verificat amb el manifest del repositori. No s'ha afegit la textura com a dependència. Crèdits: NASA Scientific Visualization Studio, Ernie Wright (USRA), Noah Petro (NASA/GSFC) i LROC Camera / Arizona State University. No s'ha provat un mapa normal real en aquesta comparativa; la gestió persistent del mapa normal té cobertura de regressió a les proves frontend.

```bash
git worktree add --detach /tmp/tl-base 974e0eb
# La còpia de base necessita trobar three i esbuild a frontend/node_modules.
cd frontend
CHROME_BIN=/ruta/chromium TERRALAB_LUNAR_ALBEDO=/ruta/lroc-2k.jpg \
  TERRALAB_LUNAR_EVIDENCE_DIR=/tmp/disc-despres node src/tests/lunar_disc_atmosphere.browser.mjs
CHROME_BIN=/ruta/chromium TERRALAB_LUNAR_ALBEDO=/ruta/lroc-2k.jpg \
  TERRALAB_LUNAR_BASELINE=/tmp/tl-base TERRALAB_LUNAR_EVIDENCE_DIR=/tmp/disc-abans \
  node src/tests/lunar_disc_atmosphere.browser.mjs
```

## Model i mesures

Es pren l'extinció V en mag/massa d'aire com a referència de gruix òptic (`τV = 0,4 ln(10) kV`). S'assigna fins a 0,097 a dispersió molecular de referència, amb dependència aproximada `λ⁻⁴`. La resta es modelitza amb aerosols, aproximació `λ⁻¹·³`, amb un factor de terbolesa respecte del valor nominal 2,5. Les longituds d'ona representatives són 650, 550 i 460 nm. La transmissió absoluta `exp(−Xτ)` substitueix, no duplica, l'enfosquiment anterior. El tram d'extinció de la superfície no es fa servir ni per a la llum del terreny ni per a la penalització estel·lar de la claror lunar.

| Cas | R, G, B de la zona il·luminada¹ | R, G, B del costat fosc / cel a la mateixa direcció¹ |
|---|---:|---:|
| Dia, 45° | 153, 177, 212 | 86, 135, 188 / 86, 135, 188 |
| Crepuscle, 45° | 139, 132, 130 | 53, 55, 74 / 53, 55, 74 |
| Nit, 45° | 130, 122, 111 | 4, 7, 16 / 4, 7, 16 |
| Nit, 10° | 63, 51, 38 | 5, 9, 16 / 5, 9, 16 |
| Nit, 2° | 20, 13, 16 | 6, 9, 16 / 6, 9, 16 |
| Més terbolesa, 10° | 41, 31, 24 | 5, 9, 16 / 5, 9, 16 |
| Sense atmosfera, 2° | 94, 93, 94 | 0, 0, 0 / 0, 0, 0 |

¹ Mitjana de zones fixes de 10 × 10 píxels (sRGB de 8 bits, no radiància científica). A 2°, el senyal lunar és feble i no és el mateix que el color del píxel total. Encara més terbolesa pot fer esvair el disc en lloc de fer-lo necessàriament més vermell. No s'infereix la terbolesa de Bortle, ni s'ha afegit un control meteorològic: la vertical reutilitza l'estat atmosfèric existent.

La comparativa inicial també va revelar una costura del cub del cel a FOV estret amb SwiftShader (visible a la primera fila a 45°). El fons ara obté el raig de la projecció inversa de la càmera amb un únic triangle persistent. Això evita que el costat fosc del disc mostregi un raig diferent del cel que té al darrere. La prova comprova el color a la mateixa direcció, amb i sense disc.

## Regressions i límits

- Compilació i suite completa del frontend: inclou `lighting_step8_7`, `lunar_sky`, sistema solar, limbe, esdeveniments astronòmics i observació. Verificació a l'entrada real amb tres nuclis SPICE (DE440s, LSK i PCK): tant la claror lunar del cel com la del Sol i la llum directa del terreny continuen responent als seus controls. Prova WebGL estel·lar: el raig central queda tapat i l'estrella veïna no canvia, a ull nu, telescopi i càmera.
- Proves Python dirigides: 55 superades, 2 omeses i 13 fallades amb el conjunt reduït de nuclis. Es reprodueix la mateixa llista de fallades a `974e0eb` amb els mateixos recursos. La comprovació de tipus també reprodueix els errors preexistents sense afegir-ne.
- L'eclipsi lunar manté la cromaticitat de l'ombra terrestre i l'atenuació local s'aplica al resultat. El contorn geomètric del disc a ull nu és opac. No hi ha canvis al perfil LOLA, al càlcul de les carenes ni de les efemèrides.
- Resta pendent homologar amb DEM real, tots els nuclis, condicions atmosfèriques mesurades i GPU física. La prova de navegador verifica l'equació i la integració visual, no una predicció instrumental del color.
