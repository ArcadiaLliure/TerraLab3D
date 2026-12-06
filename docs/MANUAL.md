# TerraLab3D — Manual d'Operacions i Guia d'Usuari Avançat

> **Edició:** Manual Oficial del Sistema · Format Consola d'Operacions Astronòmiques.  
> **Estat del programari:** Versió viva operativa basada en mòduls científics i renderitzat 3D interactiu.

---

## Índex General de la Consola

- [1. Pròleg i Arquitectura de la Interfície](#1-pròleg-i-arquitectura-de-la-interfície)
- [2. Navegació 3D, Càmera i Modes de Desplaçament](#2-navegació-3d-càmera-i-modes-de-desplaçament)
- [3. 📍 Ubicació de l'Observador i Temps Astronòmic](#3--ubicació-de-lobservador-i-temps-astronòmic)
- [4. 🌌 El Cel: Atmosfera Física, Foscor Bortle i Il·luminació](#4--el-cel-atmosfera-física-foscor-bortle-i-il·luminació)
- [5. 🌌 El Cel: Catàleg Estel·lar SIMBAD & Picking d'Inspecció](#5--el-cel-catàleg-estel·lar-simbad--picking-dinspecció)
- [6. 🌌 El Cel: Sistema Solar — Sol, Lluna 8K, Planetes, Anells i Satèl·lits](#6--el-cel-sistema-solar--sol-lluna-8k-planetes-anells-i-satèl·lits)
- [7. 🌌 El Cel: Via Làctia, Pols Galàctica de Planck i Cel Profund NGC/IC](#7--el-cel-via-làctia-pols-galàctica-de-planck-i-cel-profund-ngcic)
- [8. 🌌 El Cel: Trajectòries de 24h i Visibilitat sobre l'Horitzó Real DEM](#8--el-cel-trajectòries-de-24h-i-visibilitat-sobre-lhoritzó-real-dem)
- [9. 🌌 El Cel: Traces Estel·lars i Exposició Temporal (Star Trails)](#9--el-cel-traces-estel·lars-i-exposició-temporal-star-trails)
- [10. ⛰️ Terra: Relleu DEM 3D, Horitzó Real Calculat i Cobertura de Superfície](#10-️-terra-relleu-dem-3d-horitzó-real-calculat-i-cobertura-de-superfície)
- [11. 📐 Eines: Modes d'Observació Instrumental (Òptica i Fotografia)](#11--eines-modes-dobservació-instrumental-òptica-i-fotografia)
- [12. 📐 Eines: Instruments de Mesura Esfèrica](#12--eines-instruments-de-mesura-esfèrica)
- [13. 🌌 Constel·lacions de referència i figures pròpies](#13--constellacions-de-referència-i-figures-pròpies)
- [14. Cel: cercador d'efemèrides i d'eclipsis](#14-cel-cercador-defemèrides-i-declipsis)
- [Apèndix A — Taula de Dreceres de Teclat i Gestos Ràpids](#apèndix-a--taula-de-draceres-de-teclat-i-gestos-ràpids)
- [Apèndix B — Oracles de Càlcul Científic, Fonts de Dades i Toleràncies](#apèndix-b--oracles-de-càlcul-científic-fonts-de-dades-i-toleràncies)
- [Apèndix C — Preguntes Freqüents i Resolució d'Incidències (FAQ)](#apèndix-c--preguntes-freqüents-i-resolució-dincidències-faq)

---

## 1. Pròleg i Arquitectura de la Interfície

### 1.1. Què és TerraLab3D i per a què serveix

**TerraLab3D** és una estació de treball astronòmica i geogràfica tridimensional dissenyada per a la simulació, observació i anàlisi de la volta celeste en conjunció amb la topografia real de la Terra. A diferència dels planetaris convencionals que utilitzen horitzons plans artificials o fons bidimensionals, TerraLab3D integra models digitals d'elevació (DEM) reals amb càlculs d'efemèrides d'alta precisió (SPICE, DE440, Gaia DR3), permetent conèixer exactament com i quan un astre és visible des de qualsevol punt geogràfic del planeta.

### 1.2. Organització de la consola d'operacions

La interfície s'organitza en quatre àrees funcionals interconnectades en temps real:

![Organització de la interfície de TerraLab3D](examples/interficie/mapa-interficie.png)

![Vista general de la interfície](evidencies/interficie/interficie-general.png)

1. **Cúpula Celeste 3D (Espai Central):** Motor de renderitzat interactiu a 360° amb projecció perspectiva esfèrica, malles de terreny DEM d'alta resolució, estrelles Gaia, cossos del Sistema Solar i cel profund.
2. **Calaix de Menús Lateral (Menú d'Eines):** Desplegable amb quatre pestanyes especialitzades:
   - **📍 Ubicació:** Coordenades geodèsiques, elevació de l'observador, offsets d'ull i modes de navegació.
   - **🌌 Cel:** Control de física atmosfèrica, contaminació lumínica Bortle, Sistema Solar, Via Làctia, cel profund i trajectòries.
   - **⛰️ Terra (Topografia):** Gestió de malles DEM, perfil d'horitzó real calculat i cobertures de sòl.
   - **📐 Eines:** Simulació de sensors i òptiques (Ull nu, Càmera, Telescopi) i instruments de mesura esfèrica.
3. **HUD d'Inspecció i Estat (Inferior Esquerre):** Targeta telemètrica amb coordenades de l'observador, orientació de càmera (Az, Alt, FOV) i detall científic de l'astre seleccionat amb botons d'acció ràpida (*Centrar*, *Seguir*, *Alliberar*, *Netejar*).
4. **Línia Temporal de Simulació (Barra Inferior):** Control del rellotge astronòmic, temps universal (UTC), temps sideral local (LST), alçades solars, crepuscles i velocitat de reproducció.

Premeu el símbol **TerraLab** de la barra superior per obrir **Quant a TerraLab3D**. El podeu tancar amb **Esc** o amb **Tanca**.

![Diàleg Quant a TerraLab3D amb el logotip horitzontal](evidencies/pas1.1/finestra-quant-a.webp)

Per compartir la vista, aneu a **Eines → Captura de l’escena → Desa la captura PNG**. El fitxer conté l’escena 3D sense panells ni HUD. Marqueu **Afegeix la marca d’aigua de TerraLab3D** si voleu el logotip a la cantonada inferior dreta. Aquesta opció no modifica la vista ni la resta d’exportacions. [Pas 1.1](tasques/completat/pas1.1-identitat-visual-captures.md).

### 1.3. Com funciona per dins

TerraLab3D implementa una arquitectura desacoblada:

- **Nucli Científic (Python):** Executa els models de mecànica celeste, rotació terrestre (IAU/IERS), integració de perfils d'horitzó i mostreig d'efemèrides.
- **Pont de Comunicació (WebSocket):** Transfereix dades d'estat i buffers binaris compactes (`ArrayBuffer`) amb sincronització asíncrona no blocant basada en generacions monotòniques (*latest-wins*).
- **Adaptador Visual (Three.js / WebGL):** Manté geometries retingudes, materials de shaders físics i renderitzat fluid a 60 fps.

**Passos d'origen:** [Pas 1 — Entorn 3D executable](tasques/completat/pas1.md), [Pas 4 — Grid celeste, brúixola i HUD](tasques/completat/pas4.md).

---

## 2. Navegació 3D, Càmera i Modes de Desplaçament

### 2.1. Què fa i per a què serveix

Permet a l'observador moure lliurement la visual per tota l'esfera celeste, desplaçar-se per la topografia del terreny, fer zoom sobre detalls astronòmics i bloquejar el seguiment automàtic de qualsevol cos celeste per compensar la rotació de la Terra.

### 2.2. Com s'utilitza: Comandaments i Gestos

| Comandament | Acció | Descripció operativa |
| :--- | :--- | :--- |
| **Clic esquerre + Arrossegar** | Girar mirada | Varia de forma contínua l'Azimut ($0^\circ \to 360^\circ$) i l'Altitud ($-90^\circ \to +90^\circ$). |
| **Roda del ratolí** | Zoom òptic | Modifica el camp de visió horitzontal ($\text{FOV}$) entre $1^\circ$ (detall planetari) i $100^\circ$ (gran angular). |
| **Clic sobre un astre** | Selecció + Seguiment | Centra l'astre, obre la fitxa al HUD i activa el mode `Seguint ✓`. |
| **Tecla `F`** | Mode Avió | Intercanvia entre Mode Avió i Mode Persona |
| **Tecles `W`, `A`, `S`, `D`** | Desplaçament | Mou la càmera en mode *Caminar* (sobre la cota del terreny) o en mode *Avió*. |
| **Tecla `Esc`** | Alliberar / Reset | Desactiva el seguiment de càmera actiu i retorna al mode d'Ull nu lliure. |

#### Modes de càmera (Pestanya 📍 Ubicació)

- **Mode Trípode / Ull nu (Fix):** La càmera roman fixa al punt d'observació geogràfic. Rotació pura en azimut i altitud.
- **Mode Caminar (First-person):** L'observador camina pel terreny. El sistema calcula en cada pas la cota del terreny DEM $z_{\text{DEM}}(x, y)$ i hi afegeix l'alçada d'ull (per defecte $1.70\text{ m}$).
- **Mode Avió / Vol lliure:** Desplaçament tridimensional ràpid per explorar carenes i valls amb transicions suaus.

### 2.3. Com funciona per dins: Cinemàtica i Seguiment

La càmera es defineix en coordenades topocèntriques locals **ENU** (*East-North-Up*). La direcció de la visual es calcula mitjançant el vector unitari:

$$
\vec{v} = \begin{pmatrix}
\cos(\text{alt}) \cdot \sin(\text{az}) \\
\cos(\text{alt}) \cdot \cos(\text{az}) \\
\sin(\text{alt})
\end{pmatrix}
$$

Quan s'activa el seguiment (`focusTrackingController.startTracking`), el sistema resol a cada frame la posició topocèntrica de l'objecte objectiu $\vec P_{\text{target}}(t)$ i ajusta la matriu de rotació de la càmera mitjançant interpolació esfèrica de quaternions (Slerp), garantint un seguiment suau sense vibracions numèriques.

**Passos d'origen:** [Pas 1 — Càmera 360°](tasques/completat/pas1.md), [Pas 3.5 — Càmera translacional i modes de navegació](tasques/completat/pas3.5.md), [Pas 4 — HUD](tasques/completat/pas4.md), [Pas 12 — Cerca i seguiment](tasques/completat/pas12.md).

---

## 3. 📍 Ubicació de l'Observador i Temps Astronòmic

### 3.1. Què fa i per a què serveix

Defineix les coordenades geodèsiques i l'instant temporal exacte de la simulació. Permet situar l'observador a qualsevol punt de la superfície de la Terra i analitzar el cel en qualsevol data del passat o del futur amb màxima precisió sideral.

### 3.2. Com s'utilitza

1. Obriu la pestanya **📍 Ubicació** a la barra lateral.
2. Introduïu la **Latitud** (de $-90^\circ$ a $+90^\circ$) i la **Longitud** (de $-180^\circ$ a $+180^\circ$) en graus decimals.
3. El sistema obté automàticament l'elevació del terreny des del model DEM. Podeu afegir una **Alçada addicional** (alçada d'ull o torre d'observació).
4. A la línia temporal inferior, ajusteu l'hora amb la barra lliscant, activeu el mode **Temps real** o canvieu de data amb el calendari.
5. Activeu les caselles d'**Equador celeste**, **Grid azimut-altitud** o **Brúixola** per visualitzar les referències esfèriques.

![Esfera Celeste, Temps Sideral i Coordenades](examples/temps-coordenades.svg)

### 3.3. Com funciona per dins: Formulació Matemàtica

#### 1. Dia Julià (JD) i Segles Julians (T)

El temps universal coordinat ($\text{UT}$) es converteix en Dia Julià segons l'algorisme estàndard d'IAU/SOFA:

$$
\text{JD} = \lfloor 365.25(Y+4716) \rfloor + \lfloor 30.6001(M+1) \rfloor + D + \frac{h + m/60 + s/3600}{24} + B - 1524.5
$$

on $B = 2 - \lfloor Y/100 \rfloor + \lfloor Y/400 \rfloor$ per a dates gregorianes. El temps en segles julians des de l'època estàndard J2000.0 és:

$$
T = \frac{\text{JD} - 2451545.0}{36525}
$$

#### 2. Temps Sideral de Greenwich (GMST) i Local (LST)

Segons el model IAU, el Temps Sideral Mitjà de Greenwich a $0\,\text{h UT}$ es calcula com:

$$
\theta_{\text{GMST}} = 280.46061837^\circ + 360.98564736629^\circ \cdot (\text{JD} - 2451545.0) + 0.000387933^\circ \cdot T^2 - \left(\frac{T^3}{38710000}\right)^\circ
$$

El **Temps Sideral Local** ($\text{LST}$) a la longitud geogràfica $\lambda$ de l'observador s'obté sumant la longitud en unitats angulars:

$$
\text{LST} = \left( \theta_{\text{GMST}} + \lambda \right) \pmod{360^\circ}
$$

#### 3. Conversió de Coordenades Equatorials (ICRS) a Horitzontals Locals (ENU)

Donat un astre amb Ascensió Recta $\alpha$ i Declinació $\delta$, el seu **Angle Horari** ($\text{HA}$) és:

$$
\text{HA} = \text{LST} - \alpha
$$

L'**Altitud geomètrica** ($h$) i l'**Azimut astronòmic** ($A$) s'obtenen resolent el triangle astronòmic:

$$
\sin h = \sin \phi \cdot \sin \delta + \cos \phi \cdot \cos \delta \cdot \cos \text{HA}
$$

$$
\cos A = \frac{\sin \delta - \sin \phi \cdot \sin h}{\cos \phi \cdot \cos h}, \quad \sin A = -\frac{\cos \delta \cdot \sin \text{HA}}{\cos h}
$$

on $\phi$ és la latitud geogràfica de l'observador.

**Passos d'origen:** [Pas 2 — Ubicació geogràfica](tasques/completat/pas2.md), [Pas 3 — Rellotge de simulació i temps sideral](tasques/completat/pas3.md), [Pas 4 — Grid celeste i brúixola](tasques/completat/pas4.md).

---

## 4. 🌌 El Cel: Atmosfera Física, Foscor Bortle i Il·luminació

### 4.1. Què fa i per a què serveix

Simula la interacció de la llum solar i lunar amb l'atmosfera terrestre (dispersió de Rayleigh i Mie), reproduint amb fidelitat física el blau del cel diürn, els tons daurats i rogencs de les postes de sol, les fases crepusculars i l'impacte de la contaminació lumínica en la visibilitat de les estrelles.

### 4.2. Com s'utilitza

1. Aneu a la pestanya **🌌 Cel**.
2. **Atmosfera visual:** Activeu la casella *Atmosfera* per activar el càlcul de dispersió continu. A ull nu, **Llum lunar del cel** està activada per defecte. Podeu desactivar-la per comparar el fons i el contrast de les estrelles sense canviar la fase, la llum reflectida pel disc ni la contaminació artificial. De dia, el costat no il·luminat del disc es fon amb el blau del cel. A la nit, si la Lluna és baixa, es pot veure més càlida i més feble, sense tornar transparent el disc. A ull nu, el disc no rep guany ni revelat lunar; conserva la fase, la textura i l’extinció atmosfèrica. Si mireu amb camp molt ample, el disc ocupa pocs píxels. [Comparatives i matriu del disc baix i del camp ample](evidencies/pas7.1-e/validacio-coherencia-nocturna.md). El disc pot veure’s més groc, però el fons feble no té per què mostrar el mateix color: l’ull distingeix pitjor els colors a luminàncies baixes. A igual altura, les estrelles més febles desapareixen abans prop de la Lluna que lluny. El Bortle no decideix el color. Podeu desactivar l’atmosfera per comparar-la amb el disc sense extinció. [Comparativa del disc lunar](evidencies/pas7.1-e/validacio-atmosfera-disc.md). La claror pot ser difusa sense una aurèola nítida. Quan hi ha més aerosols, una Lluna alta pot aclarir més el cel; una Lluna baixa també es pot atenuar per la columna atmosfèrica més llarga. [Comparativa amb cel serè i bruma](evidencies/pas7.1-e/validacio-dispersio-cromatica.md). A ull nu, el fons natural, l’estimació artificial de base i la claror lunar es mostren amb la mateixa exposició de fons; no és una lectura de brillantor del monitor. [Subfita 7.1-E](tasques/completat/7.1-e-lluna.md).

**Per fotografiar el disc lunar**, comenceu amb una presa curta (p. ex., ISO 100, f/11 i 0,01–0,02 s) i activeu el revelat automàtic si voleu reforçar el contrast d’un disc resolt. La corba de revelat s’aplica a tot el disc, i només es redueix el realç de detall prop del limbe per evitar un contorn artificial. L’apilat de preses curtes redueix el soroll i permet realçar el detall fiable, però no canvia l’exposició de cada presa. La previsualització nocturna del detector de referència conserva el detall si la subpresa no satura. Per fer aflorar estrelles febles, feu una sèrie separada: l’apilat de preses sobreexposades no recupera els cràters. [Comparativa de revelat lunar](evidencies/pas7.1-e/validacio-revelat-disc-lunar.md).
3. **Sistema solar:** amagar el Sol o la Lluna desactiva el disc, la resplendor i la llum directa i les ombres d'aquell astre. No es canvien l'hora, el crepuscle, la llum difusa del cel ni la contaminació artificial. Si només desactiveu **Llum lunar del cel**, la Lluna continua il·luminant el terreny quan correspon. Amb **Ombres locals** activades, el relleu proper pot projectar ombres sobre el mateix DEM; les carenes llunyanes no entren en aquest mapa d’ombres. [Prova de llum i ombra](evidencies/pas8/ombres-dem-llum-lunar.md).
4. **Contaminació lumínica:**
   - Trieu el mode **Bortle** i seleccioneu una classe entre **1** (cel verge de muntanya o reserva astronòmica) i **9** (centre de gran metròpoli).
   - O trieu el mode **Magnitud** per fixar manualment el límit visual zenital (p. ex. $6.5\text{ mag}$).
   - **Automàtic (estimat)** consulta la biblioteca local quan canvia l'emplaçament. Hi veureu la brillantor zenital estimada (SQM), la classe Bortle equivalent, la magnitud límit zenital aproximada i OpenGeoHub VIIRS 2024. El panell indica si el punt és dins del domini de l'ajust inicial XOCL o és una extrapolació de confiança baixa. Si no hi ha cobertura o el recurs és invàlid, el panell en dona el motiu i el cel mostra una simulació base.

![Calaix de control lateral amb la pestanya Cel oberta i paràmetres astronòmics](evidencies/interficie/calaix-pestanyes.png)

### 4.3. Com funciona per dins: Formulació Matemàtica

#### 1. Fases Crepusculars segons l'Altitud Solar

La il·luminació i el color del cel s'avaluen contínuament en funció de l'altitud del centre del disc solar $h_{\odot}$:

- **Dia:** $h_{\odot} > 0^\circ$ (predomini de la dispersió de Rayleigh).
- **Crepuscle Civil:** $-6^\circ < h_{\odot} \le 0^\circ$ (l'horitzó terrestre és clarament visible; només destaquen Venus, Júpiter i estrelles de primera magnitud com Sírius o Vega).
- **Crepuscle Nàutic:** $-12^\circ < h_{\odot} \le -6^\circ$ (línia d'horitzó distingible al mar; apareixen les estrelles de navegació de segona magnitud).
- **Crepuscle Astronòmic:** $-18^\circ < h_{\odot} \le -12^\circ$ (el cel s'enfosqueix progressivament fins a l'extinció de tota llum solar residual).
- **Nit Fosca:** $h_{\odot} \le -18^\circ$ (la brillantor del cel queda determinada exclusivament per la llum zodiacal, la Lluna i la contaminació lumínica).

#### 2. Escala de Bortle, SQM i Magnitud Límit Visual

TerraLab3D aplica dues relacions diferenciades segons el mode de contaminació lumínica (`backend/src/terralab3d/domain/light_pollution/calculations.py`).

En **mode manual Bortle** ($B \in [1, 9]$), la **Magnitud Límit Visual zenital** ($m_{\text{lim}}$) es calcula amb la relació lineal empírica:

$$
m_{\text{lim}} = 7.6 - 0.5\,(B - 1)
$$

Aquesta expressió assigna $7.6\text{ mag}$ a Bortle 1, $5.6\text{ mag}$ a Bortle 5 i $3.6\text{ mag}$ a Bortle 9 (coherent amb l'apartat 5.3). En **mode manual Magnitud**, la classe Bortle equivalent aproximada s'obté mitjançant la inversa acotada a $[1, 9]$.

En **mode automàtic (VIIRS / SQM)**, a partir de la brillantor zenital estimada $\text{SQM}$ (en $\text{mag/arcsec}^2$), la magnitud límit visual a ull nu s'estima amb l'aproximació NELM d'Unihedron/Schaefer:

$$
m_{\text{lim}} = 7.93 - 5 \log_{10}\left(1 + 10^{4.316 - \text{SQM}/5}\right)
$$

En aquest mode, la classe Bortle equivalent s'assigna per llindars ordinals empírics sobre $\text{SQM}$ (no per la fórmula lineal anterior).

El límit zenital resultant ($m_{\text{lim}}$, transmès al shader com a `u_zenithMagnitudeLimit`), combinat amb l'extinció atmosfèrica per massa d'aire, la supressió crepuscular i la finestra d'atenuació, determina quines estrelles són visibles i amb quina atenuació progressiva sobre el fons del cel.

**Passos d'origen:** [Pas 7 — Cel, atmosfera i Bortle](tasques/completat/pas7.md), [Pas 8.7 — Il·luminació física](tasques/completat/pas8.7.md).

### 4.4. Font VIIRS 2024 i estat de l'estimació

El gestor de recursos mostra la variant **OpenGeoHub 2024** de `earth.light_pollution.dvnl`. Permet descarregar-la o importar el GeoTIFF oficial indicant-ne la ruta completa. Comprova la mida i l'MD5 abans de preparar els derivats. Amb `READY`, compareu Barcelona, Torroja del Priorat i el refugi d'Amitges amb la mateixa hora nocturna. El límit aproximat és de 3,5, 6,2 i 6,5 mag V, respectivament. El fons artificial és neutre i l'escena conserva la mateixa extinció per altura que en mode manual. [Subfita 7.4](tasques/completat/estimacio-viirs-contrast-estel-lar.md) · [Validació i captures](evidencies/pas7.4/xocl-2024/README.md)

La pestanya i el registre d'arrencada indiquen el commit de la còpia activa quan l'aplicació s'executa des de Git. `python -m terralab3d` utilitza el paquet vinculat a aquell Python. Podeu consultar-ne la ruta amb `python -m pip show terralab3d-core` o vincular-hi l'arbre de treball que voleu executar amb `python -m pip install --no-deps -e backend` des de la seva arrel. `python tools/run_terralab3d.py` obre directament la còpia que conté el llançador. Si diverses instàncies conviuen, comproveu el commit i el port de la pestanya.

**Estat de verificació:** la font oficial i els derivats s'han comprovat a la biblioteca configurada; la descàrrega/represa s'ha provat amb un servidor HTTP local i la targeta en un navegador local. Aquesta preparació de dades no canvia el cel. [Subfita 7.1-A](tasques/completat/7.1-a-font-viirs.md).

---

## 5. 🌌 El Cel: Catàleg Estel·lar SIMBAD & Picking d'Inspecció

El catàleg i la selecció es mantenen disponibles durant la navegació sobre el terreny. La [verificació conjunta amb vol, aterratge, horitzó i cel profund](evidencies/integracio-navegacio-simbad/README.md) correspon a la branca `integration/navegacio-simbad`.

**Cel → Camp estel·lar → Catàleg actiu** desplega **SIMBAD**, **Gaia** i **Combinat**. En iniciar l'aplicació, se selecciona Combinat si tots dos catàlegs locals són vàlids, SIMBAD si només hi ha SIMBAD, o Gaia si només hi ha Gaia. Sense cap catàleg, el camp queda buit. Una selecció manual es conserva mentre el servidor continua obert, incloses les recàrregues del navegador; reiniciar el servidor recupera la selecció automàtica.

Cada fila SIMBAD i Gaia té el botó **Baixar** dins del desplegable, amb el mateix format que les altres capes. Obre la fitxa del gestor per establir la magnitud màxima, també quan el catàleg ja és instal·lat. Baixar no selecciona aquella fila. Les opcions sense dades vàlides no es poden activar. Tecles ↑/↓ i Inici/Fi recorren les files, ←/→ permeten arribar a Baixar, Retorn selecciona i Esc tanca el desplegable.

![Selector de catàlegs amb Baixar actiu a les files](evidencies/pas5.1/biblioteca-profunditat/selector-catalegs-combinat.png)

Per ampliar la biblioteca SIMBAD, obriu **Gestionar capes → Espai Profund → Estrelles SIMBAD per magnitud**, establiu **Magnitud V màxima** —per exemple, `8`— i premeu **Descarrega per lots**. El gestor inclou totes les estrelles disponibles més brillants que el límit: una ampliació de 8 a 10 afegeix l'interval 8 < V ≤ 10. **Pausar** i **Reprendre per lots** conserven els lots verificats. Reduir la magnitud demanada no esborra dades ja instal·lades. El Sol es controla a Sistema Solar: no forma part de SIMBAD.

El catàleg anterior continua actiu durant l'ampliació i només es publica la cobertura nova quan tots els lots són vàlids. Després de la descàrrega, la biblioteca funciona sense connexió. La prova real fins a V ≤ 8 ha obtingut 40.811 registres i 40.416 fonts residents.

![Gestor SIMBAD amb magnitud màxima i biblioteca V ≤ 8](evidencies/pas5.1/lots-simbad-complet.png)

### 5.1. Fonts del camp estel·lar

La biblioteca incremental es desa a `data/sky/simbad/catalog.sqlite` de l'arrel configurada. El snapshot anterior `catalog.zip` es conserva com a punt de partida i per a compatibilitat. Els objectes amb qualitat fotomètrica E, les supernoves i les noves històriques queden fora del render. Els components d'un sistema amb fotometria integrada no es representen simultàniament amb el sistema. Les mesures provenen de diferents publicacions i la selecció té buits. Gaia resideix separat a `data/sky/gaia`. Combinat reconcilia identificadors i astrometria i exclou ambigüitats; no suma directament les dues llistes. Recursos generals d'aquesta biblioteca: SIMBAD 40.416 fonts, Gaia 62.723, Combinat 62.943; la profunditat es carrega a part segons el camp observat.

Per ampliar Gaia, premeu **Baixar** a la fila Gaia o obriu **Gestionar capes → Espai Profund → Catàleg d'Estrelles Gaia**. Indiqueu **Magnitud G màxima Gaia** i premeu **Descarrega per lots**. Si la cobertura local ja arriba a G=15, demanar 16 adquireix només les regions i els intervals pendents. **Pausar**, **Reprendre per lots** i **Cancel·lar** conserven els lots verificats; la biblioteca activa continua disponible fins a la publicació completa. Reduir l'objectiu no retalla dades. **Verifica biblioteca local** torna a detectar els fitxers i renova els recursos de la vista. **Eliminar instal·lació activa** demana confirmació i elimina els fitxers de la instal·lació activa Gaia; les còpies històriques es conserven.

![Biblioteca Gaia completa i controls de gestió](evidencies/pas5.1/biblioteca-profunditat/biblioteca-gaia-gestio.png)

La biblioteca Gaia auditada conté 43.701.261 registres declarats fins a G=15 en 2.592 tesel·les i un general històric de 62.723 fonts G < 8. **Fonts residents** compta els recursos carregats a la vista, no tota la biblioteca. El general es carrega íntegrament sense imposar G=8; les noves instal·lacions creen un cau general de les 100.000 fonts més brillants. SIMBAD usa el mateix pressupost de 100.000 registres generals i consulta la resta al seu índex local. Ull nu, càmera i telescopi carreguen profunditat per camp; un pressupost de 250.000 fonts per consulta s'indica com a truncament quan s'assoleix. No es descarreguen dades en moure la vista. Canviar de catàleg retira els recursos anteriors.

La visibilitat a ull nu segueix l'ambient; el límit manual de magnitud permet provar valors superiors a 8. La càmera aplica el model fotogràfic existent, també a la selecció i a la previsualització sense seguiment. El telescopi consulta tota la profunditat disponible del seu camp, però encara comparteix el llindar ambiental de visibilitat: no s'ha homologat un nou model de guany visual telescòpic. La prova de profunditat usa explícitament un llindar manual de 10; no és una predicció de visió humana. [Proves de píxel i picking](evidencies/pas5.1/biblioteca-profunditat/README.md).

L'homologació real de SIMBAD més profund que V=8 i la seva combinació profunda amb Gaia continuen pendents. El gestor accepta magnituds numèriques entre −27 i 100; és el rang d'entrada, no una promesa de cobertura del servei. No representa estrelles sense fotometria disponible amb magnituds inventades.

### 5.2. Cerca i inspecció

Activeu la capa d'estrelles i cerqueu «Alnilam», una designació com «HIP 746» o un identificador Gaia DR3 disponible. També podeu clicar el punt visible. L'inspector mostra la identitat, les coordenades ICRS, la procedència i les mesures disponibles. **Centrar** porta l'objecte al centre de la vista i **Seguir** hi manté la càmera mentre avança el temps. El recurs opcional **Estrelles amb nom IAU-CSN** amplia la nomenclatura amb 339 entrades de l'edició de 2022. [Catàleg IAU-CSN](https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt)

### 5.3. Bandes fotomètriques i modes d’observació

A ull nu i en la previsualització de càmera, la brillantor i el picking comparteixen la magnitud visual del catàleg actiu. SIMBAD aporta Johnson V publicada; Gaia conserva G i BP−RP, amb V estimada dins del domini de conversió i origen indicat. Combinat prioritza V publicada per a les fonts reconciliades. La magnitud és de catàleg i una estrella variable pot tenir una brillantor diferent en l'instant observat. El telescopi manté el model anterior; aquesta correcció no n'homologa la fotometria visual.

El color diferencia Johnson B−V de Gaia BP−RP i usa la conversió disponible dins del seu domini. Les entrades sense color utilitzable queden blanques. La foscor del cel, l'extinció i el relleu condicionen la visibilitat. Cada recurs viatja en un buffer binari en carregar-se o en resincronitzar la vista. La rotació del cel actualitza la transformació del recurs resident. La [visió adaptativa amb zoom](tasques/idees-per-madurar/visio-adaptativa-estrelles.md) és una proposta, encara no disponible.

**Bortle a ull nu:** amb una nit astronòmica i el mateix camp, Bortle 1 mostra més fonts febles i Bortle 9 n'oculta progressivament. El límit zenital vigent és `7,6 − 0,5·(classe−1)`; l'extinció redueix la visibilitat prop de l'horitzó i el crepuscle la redueix encara que s'hagi triat Bortle 1. La resposta de pantalla conserva el flux relatiu entre magnituds abans de comprimir-lo per representar-lo. No augmenta la profunditat científica en fer zoom.

**Contaminació Lumínica → Desactivada** retira la penalització artificial i recupera el límit natural 7,6. A Bortle 1 aquesta penalització ja és nul·la: és correcte que les estrelles no canviïn. **Atmosfera Visual → Desactivada** retira l'extinció i la supressió de crepuscle; l'oclusió pel terreny continua activa. La diferència és més marcada a baixa altitud o durant el crepuscle. Per comparar classes, manteniu hora, direcció, camp visual i catàleg. [Diagnòstic i validació](evidencies/pas5.1/fotometria-bortle/README.md).

![Camp a ull nu amb Bortle 1 i atmosfera activa](evidencies/pas5.1/fotometria-bortle/despres-bortle-1.png)

![El mateix camp amb Bortle 9](evidencies/pas5.1/fotometria-bortle/despres-bortle-9.png)

[Pas 5.1 i límits verificats](tasques/completat/pas5.1-cataleg-estellar-simbad.md) · [Picking](tasques/completat/pas6.md) · [Inspecció i seguiment](tasques/completat/pas13.md)

---

## 6. 🌌 El Cel: Sistema Solar — Sol, Lluna 8K, Planetes, Anells i Satèl·lits

### 6.1. Què fa i per a què serveix

Renderitza amb màxima precisió astromètrica i fidelitat visual el Sol, la Lluna (amb textura d'albedo i relleu LOLA de la NASA en resolució 8K), els 8 planetes del Sistema Solar (Mercuri, Venus, Mart, Júpiter, Saturn amb anells 3D, Urà, Neptú i Plutó) i els seus 461 satèl·lits naturals coneguts amb efemèrides JPL/NAIF SPICE.

### 6.2. Com s'utilitza

1. A la pestanya **🌌 Cel**, a la secció **Sistema Solar**:
   - Activeu/desactiveu la visibilitat de planetes, òrbites SPK o etiquetes de satèl·lits.
   - Activeu la casella **Superfície LRO/LOLA** per gaudir de la Lluna fotorealista en 8K.
   - Filtreu els sistemes de satèl·lits actius (Mart, Júpiter, Saturn, Urà, Neptú, Plutó).
2. Feu clic sobre qualsevol planeta o lluna per centrar-lo i inspeccionar-ne el diàmetre aparent, la distància a la Terra i les coordenades topocèntriques.

### 6.3. Com funciona per dins: Efemèrides SPICE, Fases Físiques i Anells

#### 1. Efemèrides Planetàries d'Alta Precisió (JPL DE440 & SPICE Kernels)

La posició topocèntrica $\vec r_{\text{topo}}$ de cada cos celeste respecte a l'observador terrestre es calcula restant la posició geocèntrica de l'observador $\vec R_{\text{obs}}(t)$ de la posició geocèntrica del cos $\vec r_{\text{geo}}(t)$ obtinguda dels fitxers d'efemèrides del JPL:

$$
\vec{r}_{\text{topo}}(t) = \vec{r}_{\text{geo}}(t) - \vec{R}_{\text{obs}}(t)
$$

#### 2. Geometria de Fases i Libració Lunar Topocèntrica

La fase lunar no és una textura pintada, sinó que es genera dinàmicament a partir de l'**Angle de Fase Solar** ($\Phi$):

$$
\cos \Phi = \frac{\vec{r}_{\text{moon-sun}} \cdot \vec{r}_{\text{moon-obs}}}{\lVert\vec{r}_{\text{moon-sun}}\rVert \, \lVert\vec{r}_{\text{moon-obs}}\rVert}
$$

La fracció il·luminada del disc visible és $k = \frac{1 + \cos \Phi}{2}$.  
La **libració lunar** (òptica en longitud $l$ i en latitud $b$, i física) s'avalua orientant l'esfera lunar 3D segons els angles d'Euler de rotació de la IAU (lleis de Cassini i nutació lunar), reflectint amb exactitud quin 59% de la superfície lunar és visible des de les coordenades de l'observador en cada moment.

#### 3. Inclinació Geomètrica dels Anells de Saturn

El pla dels anells de Saturn es defineix pel vector unitari del seu pol nord equatorial $\hat n_{\text{Saturn}}(\alpha_0, \delta_0)$. L'obertura o **inclinació aparent dels anells** ($B$) vista des de la Terra s'obté directament del producte escalar:

$$
\sin B = \hat{n}_{\text{Saturn}} \cdot \frac{\vec{r}_{\text{Saturn-obs}}}{\lVert\vec{r}_{\text{Saturn-obs}}\rVert}
$$

Quan mostres la Lluna, el disc tapa les estrelles del fons també pel costat fosc, a ull nu, amb telescopi i en mode fotogràfic.

**Passos d'origen:** [Pas 8 — Sol, Lluna i planetes](tasques/completat/pas8.md), [Pas 8.5 — Superfície lunar LRO/LOLA](tasques/completat/pas8.5.md), [Pas 8.6 — Planetes, anells i satèl·lits](tasques/completat/pas8.6.md), [Pas 9 — Eclipsis i separacions](tasques/completat/pas9.md).

---

## 7. 🌌 El Cel: Via Làctia, Pols Galàctica de Planck i Cel Profund NGC/IC

### 7.1. Què fa i per a què serveix

Representa l'estructura a gran escala de la nostra galàxia i de l'univers profund: el mapa panoràmic de catàlegs estel·lars NASA/SVS a 360°, el mapa d'opacitat de pols interestel·lar de Planck (ESA) i el catàleg OpenNGC/IC amb més de 13.000 nebuloses, galàxies i cúmuls estel·lars. El panorama omet fonts brillants, però encara conté les febles: no és una fotografia de nebuloses ni un mapa sense estrelles. En mode càmera queda exclòs per evitar duplicitats amb les fonts puntuals i taques en ampliar-lo; en sortir-ne es recupera la visibilitat seleccionada sense baixar-lo de nou.

### 7.2. Com s'utilitza

1. La **Via Làctia** s'activa automàticament per defecte en iniciar l'aplicació.
2. A la pestanya **🌌 Cel**, activeu **Pols de Planck** per visualitzar els núvols de pols interestel·lar en infraroig.
3. Activeu la casella **Cel profund (NGC/IC)** per visualitzar nebuloses i galàxies amb etiquetes i imatges integrades.
4. Utilitzeu el cercador per trobar objectes emblemàtics (ex: *M31*, *M42*, *NGC 7000*, *NGC 7293*).

Els cercles i el·lipses NGC són **anotacions**, no llum de l'objecte: mantenen un traç fi en pantalla i es dibuixen després del detector. El revelat fotogràfic no n'amplifica ni el traç ni el halo. [Comparació amb les Plèiades](evidencies/pas19.1/pleiades/README.md).

### 7.3. Com funciona per dins: Coordenades Galàctiques (l, b)

Les textures galàctiques s'orienten transformant de l'equador ICRS a les coordenades del pla galàctic mitjançant la matriu de rotació de la IAU (amb el pol nord galàctic a $\alpha = 192.85948^\circ, \delta = 27.12825^\circ$):

$$
\begin{pmatrix}
\cos b \cos(l - 33^\circ) \\
\cos b \sin(l - 33^\circ) \\
\sin b
\end{pmatrix} = \begin{pmatrix}
-0.054876 & -0.873437 & -0.483835 \\
0.494109 & -0.444830 & 0.746982 \\
-0.867666 & -0.198076 & 0.455984
\end{pmatrix} \begin{pmatrix}
\cos \delta \cos \alpha \\
\cos \delta \sin \alpha \\
\sin \delta
\end{pmatrix}
$$

En mode automàtic, el contrast de la Via Làctia baixa de manera contínua amb el mateix límit visual zenital que controla les estrelles. En els modes manuals, el shader parteix de la brillantor normalitzada del cel. En tots dos casos, el crepuscle redueix el contrast de la panoràmica. Si seleccioneu un objecte del cel profund, el marcador i l'inspector mostren el nom de catàleg.

**Passos d'origen:** [Pas 10 — Via Làctia i Planck](tasques/completat/pas10.md), [Pas 11 — Cel profund NGC/IC](tasques/completat/pas11.md), [Pas 12 — Cerca astronòmica](tasques/completat/pas12.md).

---

## 8. 🌌 El Cel: Trajectòries de 24h i Visibilitat sobre l'Horitzó Real DEM

### 8.1. Què fa i per a què serveix

Projecta la trajectòria aparent de 24 hores cap endavant de qualsevol astre seleccionat, avaluant de forma rigorosa si en cada instant és visible o queda ocult darrere de les muntanyes i carenes del relleu local (DEM).

![Estats visuals de la trajectòria](examples/pas22/estats-trajectoria.png)

### 8.2. Com s'utilitza

1. Seleccioneu qualsevol cos celeste (Sol, Lluna, planeta, estrella o objecte NGC).
2. La casella **Trajectòria de l'objecte** a la pestanya **Cel** ve activada per defecte.
3. El sistema calcula la trajectòria per a un interval complet de **24 hores**.
4. **Conservació contínua de la línia:** Quan moveu la línia de temps o canvieu l'hora dins d'aquestes 24 hores, la línia de trajectòria es manté dibuixada sense parpellejos ni recàlculs innecessaris. El marcador lluminós de posició actual s'anima en temps real al llarg del traç.
5. Si desplaceu el temps més enllà de les 24 hores o canvieu d'astre o d'observador, el sistema recalcula automàticament el nou interval.

#### Llegenda de Visibilitat

- `━━━━` **Cian continu brillant:** Segment visible per sobre de les muntanyes.
- `┄ ┄ ┄` **Lila neó discontinu:** Segment ocult darrere del relleu 3D (visible clarament a través de les muntanyes).
- `┄ ┄ ┄` **Lila clar puntejat:** Segment situat per sota de l'horitzó per curvatura terrestre.
- `┈ ┈ ┈` **Ambre puntejat:** Posició de l'astre insuficient per calcular la visibilitat.

En pujar o baixar, l'horitzó de referència es desplaça i la trajectòria seleccionada es recalcula. Les hores de sortida i posta dels cossos amb disc corresponen al contacte del limbe superior amb l'horitzó. Als sectors sense DEM, el panell indica l'aproximació per curvatura. Els temps depenen de la cobertura del relleu i del model de refracció configurat.

| Enquadrament panoràmic complet: Trajectòria de 24h a la nit amb Alba i Posta simultànies |
| :---: |
| ![Trajectòria completa de 24h amb etiquetes d'alba i posta](evidencies/pas22/trajectoria-completa.png) |
| *Vista general nocturna en gran angular (FOV 115°) amb la Lluna en culminació meridional. En un únic enquadrament s'observa l'arc sencer de 24h, l'etiqueta d'Alba (`↑ Alba 17:00:27 · Az 126.5°`) a l'est, la de Posta (`↓ Posta 01:49:19 · Az 234.9°`) a l'oest i el traçat discontinu lila penetrant sota la línia de carena de les muntanyes.* |

### 8.3. Com funciona per dins: Refinament de Creuaments per Bisecció

El sistema mostreja la posició de l'astre en 128 intervals adaptatius i avalua la funció d'elevació aparent respecte a la silueta de l'horitzó $h_{\text{DEM}}(\text{az})$:

$$
f(t) = \text{alt}_{\text{astre}}(t) - h_{\text{DEM}}(\text{az}(t))
$$

Quan es detecta un canvi de signe $f(t_1) \cdot f(t_2) < 0$, el coordinador Python aplica un algorisme de **bisecció d'arrels** per determinar l'instant exacte del creuament $t^{\ast}$ amb precisió subsegon.

**Passos d'origen:** [Pas 9 — Trajectòries](tasques/completat/pas9.md), [Pas 15 — Perfil d'horitzó](tasques/completat/pas15.md), [Pas 22 — Trajectòries i visibilitat sobre l'horitzó real](tasques/completat/pas22-trajectories-visibilitat.md).

### El millor d'aquesta nit

Obre **Cel → El millor d'aquesta nit**. Amb OpenNGC instal·lat, hi veuràs fins a cinc recomanacions amb icona i franges en UTC. Clica la targeta per centrar-hi la vista sense canviar l’hora. **Més…** obre el rànquing sencer, amb cerca i filtre d’orientació. Si et mous o canvies de data, prem **Actualitza**. «Horitzó astronòmic» indica que la franja no està validada contra el relleu.

![El millor d'aquesta nit amb icones per tipus](evidencies/pas31/panell-recomanacions.webp)

**Pas d’origen:** [Pas 31 — Recomanacions](tasques/completat/pas31-millor-nit-planificador.md). La banda editable i «Afegir al pla» encara no estan disponibles ([Pas 31.2](tasques/pendent/pas31.2-planificador-observacio.md)).


---

## 9. 🌌 El Cel: Traces Estel·lars i Exposició Temporal (Star Trails)

### 9.1. Què fa i per a què serveix

Simula captures fotogràfiques de molt llarga exposició, acumulant de forma progressiva les traces circulars que descriuen les estrelles al voltant del pol celeste a mesura que la Terra gira.

### 9.2. Com s'utilitza

1. A la pestanya **🌌 Cel**, obriu la secció **Traces estel·lars (Star Trails)**.
2. Premeu **Iniciar exposició** i avanceu el temps de simulació. La càmera s'orientarà automàticament cap al pol celeste (Polaris a l'hemisferi nord) i començarà a dibuixar els arcs lluminosos continus.
3. Premeu **Pausa** per aturar la captura o **Reiniciar** per netejar el buffer.

### 9.3. Com funciona per dins

El mòdul acumula a la GPU segments de línia obtinguts per la integració de la velocitat angular sideral de la Terra:

$$
\omega_{\text{sideral}} = \frac{2\pi}{86164.0905\,\text{s}} \approx 7.292115 \times 10^{-5}\,\text{rad/s}
$$

mantenint un nombre fitat de recursos de GPU mitjançant buffers circulars retinguts.

**Passos d'origen:** [Pas 14 — Traces circumpolars](tasques/completat/pas14.md).

---

## 10. ⛰️ Terra: Relleu DEM 3D, Horitzó Real Calculat i Cobertura de Superfície

### 10.1. Què fa i per a què serveix

Reconstrueix la topografia tridimensional del paisatge al voltant de l'observador a partir de models digitals d'elevació (DEM), calcula la silueta d'horitzó real a 360° tenint en compte la curvatura de la Terra i la refracció atmosfèrica, i aplica textures categòriques de Land Cover amb identificació en passar el ratolí.

### 10.2. Com s'utilitza

- A la pestanya **⛰️ Terra (Topografia)**:
  - Activeu **Horitzó real** per calcular l'oclusió sobre les muntanyes.
  - El relleu es carrega per tessel·les. Cada zona es refina a mesura que arriben les peces de més detall. El perfil d'horitzó i la malla tenen indicadors propis. La malla indica la proporció de superfície amb DEM dins del radi. [Vista aèria del terreny per tessel·les](evidencies/navegacio-cel/README.md#terreny-per-tesselles-i-vol-continu)
  - Activeu **Cobertura de superfície** per visualitzar boscos, conreus, masses d'aigua i zones urbanes.
  - Feu clic amb el botó dret sobre el relleu i trieu **Goto** per volar al punt. Si hi ha una carena al pas, la càmera puja abans de creuar-la. Durant el trajecte, el Goto s'ajusta al relleu que arriba. Una ordre de moviment reprèn el control manual.
  - Premeu **F** en mode avió per aterrar a les coordenades actuals. Si falta l'elevació, la càmera manté la posició i espera el DEM. Podeu reprendre el vol amb les tecles de moviment.
  - **Reubicar**, a la pestanya **Ubicació**, fixa directament les coordenades i l'alçada addicional introduïdes. La càmera torna al nou origen i el relleu es prepara en segon pla. [Prova de navegació i reubicació](evidencies/navegacio-cel/README.md#goto-reubicació-i-progrés-del-relleu)
  - Passeu el ratolí sobre el relleu per veure el tipus de cobertura vegetal en una etiqueta emergent.

### 10.3. Com funciona per dins: Càlcul de l'Horitzó Angular Topogràfic

L'altitud de l'horitzó angular des de la posició de l'observador a alçada $h_0$ a una distància $d$ sobre la cota $h(d)$ s'avalua considerant la curvatura terrestre i la refracció atmosfèrica mitjançant el **radi terrestre efectiu** $R_{\text{eff}}$, per defecte $7R/6$ amb refracció activada:

$$
\theta_{\text{hor}}(\text{az}) = \max_{d \in [0, d_{\max}]} \left[ \arctan\left( \frac{h(d, \text{az}) - h_0 - \frac{d^2}{2 R_{\text{eff}}}}{d} \right) \right]
$$

La tangent a l'esfera cau a $-\arccos\!\left(\frac{R_{\text{eff}}}{R_{\text{eff}} + h_0}\right)$ per sobre del nivell del mar. És el límit visual als sectors sense relleu disponible i el límit inferior del perfil DEM mostrejat. La zona sense cobertura conserva un fons uniforme per davall de la tangent.

**Passos d'origen:** [Pas 15 — Elevació i horitzó](tasques/completat/pas15.md), [Pas 16 — Terreny 3D retingut](tasques/completat/pas16.md), [Pas 17 — Superfície categòrica](tasques/completat/pas17-superficie-progressiva.md).

---

## 11. 📐 Eines: Modes d'Observació Instrumental (Òptica i Fotografia)

### 11.1. Què fa i per a què serveix

Permet simular la visió a través d'instruments òptics reals: ull humà natural (*Naked Eye*), càmeres fotogràfiques amb diferents formats de sensor i distàncies focals, i telescopis astronòmics amb oculars intercanviables.

| Ull nu (*Naked Eye*) | Càmera fotogràfica (*Camera*) | Telescopi (*Scope*) |
| :---: | :---: | :---: |
| ![Ull nu](evidencies/pas19/eye.png) | ![Càmera](evidencies/pas19/camera.png) | ![Telescopi](evidencies/pas19/telescope.png) |
| *Visió humana natural a 360°.* | *Simulació de sensor (Full Frame, APS-C) i focal.* | *Reticle circular d'ocular i magnificació.* |

### 11.2. Com s'utilitza

1. A **Ubicació → Navegació**, trieu el mode d'observació al costat de caminar/volar:
   - **Mode Càmera:** Seleccioneu *APS-C*, *Full Frame* o un perfil personal, i la focal de l'objectiu. El marc mostra el camp de visió derivat del sensor.
   - **Mode Telescopi:** Definiu la distància focal del tub òptic i de l'ocular per calcular el cercle de camp i l'augment.

### 11.3. Com funciona per dins: Òptica Geomètrica

El camp de visió horitzontal ($\mathrm{FOV_h}$) i vertical ($\mathrm{FOV_v}$) d'un sensor de dimensions $w_{\text{sensor}} \times h_{\text{sensor}}$ i distància focal $f$ es calcula com:

$$
\text{FOV}_{\text{h}} = 2 \arctan\left( \frac{w_{\text{sensor}}}{2 f} \right), \quad \text{FOV}_{\text{v}} = 2 \arctan\left( \frac{h_{\text{sensor}}}{2 f} \right)
$$

La magnificació telescòpica s'obté com $M = \frac{f_{\text{telescopi}}}{f_{\text{ocular}}}$.

La previsualització permet **una presa o un apilat immediat**: indica **Nombre de captures** i **Exposició per captura**, i consulta la **Integració total** calculada. La mitjana conserva el nivell de fons de cada presa i redueix el soroll; **Revelat automàtic** permet destacar el senyal feble sense controls d'edició. El detector és de referència: el preset Canon EOS 90D n'aporta la geometria, sense certificar-ne l'electrònica. Al telescopi, tria **Visual** (amb càlcul de magnitud límit segons obertura, pupil·la de sortida i espícules subtils de 4 braços) o **Fotogràfic** per a la càmera al focus del tub. [Proves i limitacions del Pas 19.1](evidencies/pas19.1/README.md) i [comparativa de realisme estel·lar](evidencies/pas19.1/realisme-estellar/README.md).

A igual focal, obrir el diafragma i augmentar els segons per presa capten més fotons; ISO canvia el guany. **Seguiment** ancora el centre actual en coordenades celestes sense exigir una selecció; mou l'objectiu i compensa la rotació mentre avança el temps. En fotografia, un clic només selecciona: el doble clic centra. El pan reancora el camp i el zoom conserva la coordenada. Desactivar el seguiment fixa l'orientació actual i distribueix el flux al llarg de la traça de cada subpresa. El recurs vigent es conserva durant les consultes; canviar de catàleg sí que retira les dades de l'anterior.

![Controls d'apilat i integració total](evidencies/pas19.1/chrome-camera-apilada.png)

El perfil estel·lar fotogràfic de referència (V3) conserva el nucli compacte i distribueix una ala interior (`1,50%` a `3,0σ`), una aurèola exterior **Moffat `β=1.8`** (`0,80%` a `14,0σ`) i espícules de difracció subtils coherents amb l'òptica (6 braços en càmera, 4 en telescopi) **abans** de saturar al sostre real de sensor. En ull nu i telescopi visual s'aplica també una PSF física (nucli + aurèola Moffat `β=2.5`) amb quadratura subpíxel 3×3 i control d'inflament al zoom. [Captures i proves del perfil](evidencies/pas19.1/pleiades/README.md) i [comparativa visual](evidencies/pas19.1/realisme-estellar/README.md).

El color conserva l'índex observat: **BP−RP de Gaia no és B−V de Johnson**. Amb Gaia disponible es manté BP−RP amb calibratge empíric monòton `BP−RP → Teff` (`terralab.gaia-teff-srgb.v2`, amb suport opcional d'extinció `e_bp_rp` quan un catàleg l'aporti); sense aquest índex, SIMBAD aporta B−V (acollat al domini `[-0,4, 2,0]`). Es transformen per camins separats a CIE XYZ i sRGB/D65. L'enrogiment observat es conserva i una font sense color conegut es representa amb blanc neutre. Aquest model no reprodueix els filtres Bayer ni el balanç de blancs d'una càmera comercial. [Proves i comparació de color](evidencies/pas19.1/color/README.md).

La llum de fons i les fonts es componen en HDR lineal abans de la corba de pantalla (`knee = 0,85` fora de fotografia) i d'una única codificació sRGB final. En ampliar sobtadament el camp angular (`> 1,35×`), el con profund estret anterior es retira immediatament per evitar que quedi un cercle dens al centre mentre arriba la consulta completa vectoritzada. Les febles conserven una jerarquia discreta i les intenses mostren aurèola progressiva i espícules proporcionals al seu flux. El límit calculat V no afegeix fonts més febles que les disponibles a SIMBAD V/Gaia G.

Pots obrir dues vistes amb enquadraments diferents: cadascuna conserva el seu camp profund i la seva selecció. El temps, el catàleg i els paràmetres instrumentals continuen compartits. Obrir una pestanya no canvia el mode de les altres. Després d'actualitzar al protocol 4, recarrega les pestanyes antigues amb **Ctrl+F5**.

Per comparar una sèrie, mantén ISO, obertura i segons per presa i canvia N=1 a N=16: la desviació del soroll de la mitjana baixa a la quarta part. **6×20 s** inclou sis lectures i conserva la saturació de cada presa de 20 s; no equival al retall d'**1×120 s**. Si les preses ja estan cremades, apilar-les no recupera el detall. El revelat opcional retira el pedestal conegut del fons i aplica una asinh a la luminància, amb el mateix estirament a igual subpresa. Conserva les proporcions RGB fins al límit representable; prop del blanc combina aquesta resposta amb la corba per canal. El soroll residual es continua veient i un fons saturat es manté saturat.

La [comparació fixa d'Orió](evidencies/pas19.1/orio/README.md) corregeix el vel gris que deixava l'antic punt de negre a tres desviacions sota el fons. Es conserven el senyal lineal i la PSF: el contrast millora en retirar aquest pedestal. Per reproduir-la: sensor APS-C, 729,574 mm, f/1,8, ISO 800, 29 captures de 30 s, seguiment i revelat activats, camp 1,85° × 1,23°, Bortle 4. Aquests paràmetres reprodueixen la prova del simulador; no són els paràmetres desconeguts de la fotografia de referència. La nebulositat detallada de M42/Running Man no està implementada.

![Orió: fons i color estel·lar amb el revelat corregit](evidencies/pas19.1/orio/despres-chrome-revelat.png)

A **Gestionar capes**, el recurs **Via Làctia difusa fotogràfica** baixa el panorama públic ESO/S. Brunier i en prepara el derivat local. Amb **Via Làctia** activa es mostra en càmera i telescopi fotogràfic; sense aquest recurs el model conserva el fons mitjà de cel, però no dibuixa la banda difusa. L'original NASA i Planck es conserven per a la vista visual. El derivat ESO retira pics compactes i suavitza estructures d'aproximadament 1,4°: no aporta detall fi a grans augments. El seu nivell és relatiu, no una radiància mesurada. El crèdit ESO/S. Brunier apareix al HUD.

La comparació amb la Canon 90D de Lladurs conserva 14 mm, f/2,8, ISO 3200, 20 s i **Seguiment desactivat**. L'hora exacta, la solució astromètrica i la resposta electrònica/JPEG no estan verificades; les 9.410 deteccions aportades no són una certificació del recompte del simulador. La primera consulta Gaia d'un camp ample pot trigar desenes de segons; espera que el panell deixi d'indicar que carrega abans de comparar densitats. [Resultats i limitacions vigents](evidencies/pas19.1/README.md).

![Càmera amb composició lineal, 50 s a ISO 200](evidencies/pas5.1/seguiment-continu/instrumental-chrome-50s-iso200-seguiment.png)

A la branca de desenvolupament del [Pas 39](tasques/pendent/pas39-anells-ura.md), **Cel → Sistema solar → Anells d’Urà** permet amagar o permetre la capa del mode càmera sense afectar Urà ni els anells de Saturn. «Permès» no garanteix que es dibuixin: la capa necessita un perfil fotomètric calibrat per a la geometria actual i encara no se'n distribueix cap.

**Passos d'origen:** [Pas 19 — Modes d'observació instrumental](tasques/completat/pas19-modes-optics.md) i [Pas 19.1 — Apilat fotogràfic i realisme instrumental](tasques/completat/pas19.1-apilat-fotografic.md).

---

## 12. 📐 Eines: Instruments de Mesura Esfèrica

### 12.1. Què fa i per a què serveix

Permet traçar instruments de mesura directa sobre l'esfera celeste: regles de distància angular (cercle màxim), cercles esfèrics, quadrats i rectangles orientats, amb càlcul rigorós de distàncies en graus, minuts i segons (°, ′, ″) i àrees en graus quadrats ($\text{deg}^2$) o estereoradiants ($\text{sr}$).

![Quatre eines de mesura esfèrica desplegades](evidencies/pas21/four-tools.png)

### 12.2. Com s'utilitza

1. Aneu a la pestanya **📐 Eines** i trieu una eina: **Regla**, **Cercle**, **Quadrat** o **Rectangle**.
2. Feu clic i arrossegueu sobre la cúpula 3D per traçar la figura.
3. Utilitzeu les nanses de vora per redimensionar o rotar la mesura.
4. Desfeu o torneu a aplicar canvis amb `Ctrl+Z` / `Ctrl+Y` o mitjançant els botons de la interfície:

![Edició, eliminació i historial desfer](evidencies/pas21/edit-delete-undo.png)

### 12.3. Com funciona per dins: Geometria Esfèrica i Fórmula del Semiversin

La separació angular $\Delta \sigma$ entre dos punts $(\alpha_1, \delta_1)$ i $(\alpha_2, \delta_2)$ es resol mitjançant la **fórmula del semiversin** (*haversine*), immune a errors d'arrodoniment en angles petits:

$$
\text{hav}(\Delta \sigma) = \sin^2\left(\frac{\delta_2 - \delta_1}{2}\right) + \cos \delta_1 \cos \delta_2 \sin^2\left(\frac{\alpha_2 - \alpha_1}{2}\right)
$$

$$
\Delta \sigma = 2 \arcsin\left(\sqrt{\text{hav}(\Delta \sigma)}\right)
$$

L'àrea ($A$) d'un polígon esfèric de $n$ vèrtexs amb angles interiors $\theta_i$ es calcula a partir de l'**excés esfèric de Girard** ($E$):

$$
E = \left( \sum_{i=1}^n \theta_i \right) - (n - 2)\pi \quad [\text{sr}]
$$

$$
A = E \cdot \left(\frac{180}{\pi}\right)^2 \quad [\text{deg}^2]
$$

**Passos d'origen:** [Pas 21 — Eines de mesura esfèrica](tasques/completat/pas21-eines-mesura.md).

---

## 13. 🌌 Constel·lacions de referència i figures pròpies

### 13.1. Cerca i observació

El cercador reconeix el nom llatí i l'abreviatura de cadascuna de les 88 constel·lacions IAU. En seleccionar-ne una, TerraLab3D mostra la figura visual adoptada, centra el seu centre calculat sobre aquest traçat i permet aplicar-hi el seguiment i la trajectòria del cel com a qualsevol altre objectiu equatorial fix.

Les línies visibles són un **traçat visual de referència**, no fronteres ni línies oficials de la IAU. El centre i el radi d'enquadrament també descriuen aquest traçat. En el cas de Serpens, Caput i Cauda pertanyen a una única constel·lació però es mantenen com dos components desconnectats.

### 13.2. Edició de figures pròpies

1. Aneu a **📐 Eines → Constel·lacions** i creeu o seleccioneu un grup.
2. Activeu **Editar** i feu clic prop d'una estrella visible; la candidata ha d'estar a un màxim de 16 píxels.
3. Useu **Traç nou** per començar un component discontinu, i **Finalitzar** per sortir de l'edició.
4. Podeu reanomenar, eliminar, desfer i refer durant la sessió. El document es desa entre reinicis, però l'historial de desfer/refer no.
5. **Mostrar totes** només canvia la visibilitat del catàleg i no modifica les figures pròpies.

| Constel·lació personalitzada sencera aïllada | Catàleg oficial de constel·lacions (Zoom-out complet) |
| :---: | :---: |
| ![Constel·lació personalitzada sencera](evidencies/pas23/edicio-i-visibilitat.png) | ![Catàleg de constel·lacions en zoom-out](evidencies/pas23/constellacio-amb-trajectoria.png) |
| *Figura pròpia («Triangle d'Estiu propi») en verd maragda (`#6ee7a8`) visualitzada sencera i amb marges confortables sobre la Via Làctia, sense altres constel·lacions actives.* | *Panoràmica de la volta celeste en zoom-out màxim (FOV 115°) mostrant la xarxa de constel·lacions de referència en blanc (Cygnus, Aquila, Pegasus, Sagittarius, Hercules...) sense constel·lacions d'usuari.* |

El traçat de referència deriva de d3-celestial sota BSD-3-Clause. L'avís complet, el commit i els fitxers d'origen consten a [THIRD-PARTY.md](../THIRD-PARTY.md).

**Pas d'origen:** [Pas 23 — Constel·lacions](tasques/completat/pas23-constellacions.md).

---

## 14. Cel: cercador d'efemèrides i d'eclipsis

Obre **Cel**. Els tres resums es despleguen amb el seu títol i tenen **Més…** sota les targetes. A **El millor d'aquesta nit**, prem una targeta per centrar-hi la vista. Clica **Més…** per obrir **Explora el cel**. Hi ha el rànquing complet de la nit: escriu un fragment (per exemple, `iNg Nebula` troba la Ring Nebula), filtra l'orientació o carrega més targetes. En canviar de lloc o de data, fes **Actualitza**. Els horaris són estimacions UTC. [Pas 31](tasques/completat/pas31-millor-nit-planificador.md).

![Cerca per un fragment del nom d'un objecte visible](evidencies/pas31/cerca-ring-nebula.webp)

**Properes efemèrides** carrega les fites en segon pla quan la connexió, el lloc i l'hora ja estan disponibles. Mostra fins a cinc fites i reutilitza la llista en desplegar el panell o moure el rellotge mentre encara cobreixi l'hora. Es renova quan canvia el lloc o el perfil del relleu, quan la data queda fora de la llista desada o quan calen més fites. Les aproximacions només es mostren si els dos actors són per sobre de l'horitzó local i el càlcul estima que la llum solar deixa prou contrast. Els objectes difusos del cel profund es reserven a la nit astronòmica. Si el relleu és actiu, és necessari un perfil verificat en la direcció corresponent. En clicar una fita, el rellotge es fixa a la seva hora. Si té més d'un actor resoluble, la càmera segueix el punt mitjà i ressalta tots els actors amb etiquetes pròpies fins que alliberes o canvies la selecció. **Més…** obre la pestanya **Efemèrides**, amb fins a dos anys de simulació. Els filtres de dates, tipus i nom s'apliquen automàticament en canviar-los. **Previsualitza** o **Reprodueix**, quan està disponible, no toca l'escena principal; mostra els discos aparents, no pas una fotografia. [Passos 32–33](tasques/completat/pas33-cercador-objectes-efemerides.md) · [Pas 34](tasques/completat/pas34-previsualitzacions-efemerides.md).

Amb el catàleg OpenNGC gestionat, escriu `M45` o `Plèiades` a **Cerca objecte** o al filtre **Objecte o cos** de les efemèrides. Tots dos noms identifiquen el cúmul obert Melotte 22. `NGC 1432` identifica la nebulosa de Maia i té resultats propis. Una aproximació al centre del cúmul no és una ocultació de les seves estrelles.

**Trànsits davant del Sol i ocultacions lunars.** A **Cel → Properes efemèrides → Més…**, tria un dels dos tipus. El primer permet cercar Mercuri o Venus fins a vint anys dins de la cobertura SPICE. En les ocultacions, la Lluna tapa un planeta o una estrella brillant disponible al SIMBAD local; sense aquest catàleg només s'hi mostren les planetàries. Obre **Contactes** per veure quines fases se situen per sobre del relleu i els trams que en queden visibles. Una targeta et porta al primer contacte visible o a un instant del tram visible i centra el Sol o la Lluna. Pots arrossegar la línia de temps després de centrar un fenomen: la càmera segueix l'actor o el grup seleccionat mentre els astres i el fons d’estrelles s’actualitzen junts. En fer un salt llarg, el cel va directament a la nova hora en lloc de recórrer el camí curt entre les dues posicions. En deixar anar la barra, s’aplica l’hora exacta abans que el rellotge torni a avançar. El resum reutilitza la llista desada si cobreix la nova hora. Els trànsits solars s’hi inclouen de dia. Per defecte, les ocultacions lunars només es mostren si es veu algun tram amb prou contrast estimat. Just després de la posta del Sol, la majoria d'estrelles encara no es veuen: el filtre té en compte la magnitud i l'altura de cada actor. A **Més…**, marca **Inclou ocultacions lunars sense contrast verificat** per consultar també els contactes geomètrics, inclosos els diürns. És una estimació per llum solar, no una predicció meteorològica ni instrumental. **No miris el Sol sense protecció solar homologada i adequada a l'instrument.** [Pas 36.2](tasques/completat/pas36.2-transits-solars-ocultacions.md).

![Cerca dels trànsits de Mercuri i detall dels contactes](evidencies/pas36.2/transit-mercuri.webp)

![Ocultació lunar de Saturn amb els quatre contactes](evidencies/pas36.2/ocultacio-saturn.webp)

![Fites automàtiques al directori](evidencies/pas33/efemerides-automatiques.webp)

**Propers eclipsis** mostra fins a cinc eclipsis locals: els visibles i els totals amb la totalitat tapada pel relleu. En aquest últim cas la targeta manté **Total** i indica que la totalitat no és visible des de la ubicació actual. Si se'n veu la fase parcial, hi pots saltar; si no se'n veu cap fase, la targeta no mou el rellotge. Les targetes centren el Sol o la Lluna, segons el tipus d'eclipsi. **Més…** obre la pestanya **Eclipsis** amb cinc anys de cerca. Obre **Contactes** per veure les fases i els trams visibles. Desmarca **Vista local** i prem **Cerca** per consultar el catàleg mundial. Els eclipsis sota l'horitzó astronòmic o que no es produeixen des d'aquí només consten al catàleg mundial. Pots alternar pestanyes amb ←/→ i tancar la finestra amb Esc. [Pas 35](tasques/completat/pas35-pestanya-eclipsis.md).

Sota l'hora hi veuràs la **durada completa**, la **durada de la totalitat** si n'hi ha i el **percentatge màxim de superfície coberta**: 100 % si és total i dos decimals si és parcial. Les durades descriuen l'eclipsi, no el temps que queda per sobre del relleu. L'avatar mostra el màxim local: un disc negre amb corona il·lustrativa si el Sol queda cobert del tot, amb tons més càlids prop de l'horitzó, o la part del Sol que queda il·luminada si és parcial. En un eclipsi lunar mostra l'ombra sobre la Lluna i no té corona.

![Eclipsi solar visible des de Tarragona el 12 d’agost de 2026](evidencies/pas35/eclipsi-local-tarragona.webp)

![Aspecte al màxim local d'un eclipsi solar parcial](evidencies/pas35/eclipsi-parcial-al-maxim.webp)

![Eclipsi sota l’horitzó, consultable només al catàleg mundial](evidencies/pas35/cataleg-mundial-eclipsi-no-visible.webp)

Selecciona la Lluna o un planeta i obre **Properes fites** a la fitxa. Mostra fins a vuit esdeveniments dins dels 365 dies posteriors a la data simulada. Les fites són geocèntriques: «oposició», per exemple, no implica que el cos sigui visible des del teu lloc. Aquestes consultes requereixen recursos SPICE. [Pas 36](tasques/completat/pas36-esdeveniments-objectes.md).

![Fites de la Lluna a la fitxa del cos](evidencies/pas36/fites-lluna.webp)

## Apèndix A — Taula de Dreceres de Teclat i Gestos Ràpids

| Tecla / Gest | Acció | Context operatiu |
| :--- | :--- | :--- |
| `Esc` | Allibera seguiment de càmera / Tanca diàlegs / Retorna a Ull nu | Global |
| `W`, `A`, `S`, `D` | Desplaçament de càmera endavant, esquerra, enrere, dreta | Mode Caminar / Avió |
| `F` | Intercanvi entre mode caminar i mode avió | Mode Caminar / Avió |
| `Espai` | Pausa / Reprèn el rellotge de simulació temporal | Global |
| `Ctrl + Z` | Desfer la darrera mesura o edició | Eines de mesura |
| `Ctrl + Y` / `Ctrl + Shift + Z` | Refer la darrera mesura desfeta | Eines de mesura |
| `Supr` / `Delete` | Elimina la mesura esfèrica seleccionada | Eines de mesura |
| `Roda del ratolí` | Zoom / Variació contínua del camp visual ($\text{FOV}$) | Global |
| `Clic esquerre` | Selecció d'astres, identificació Gaia o punts DEM | Global |

---

## Apèndix B — Oracles de Càlcul Científic, Fonts de Dades i Toleràncies

| Mòdul | Font de dades científica / Oracle | Tolerància de validació |
| :--- | :--- | :--- |
| **Temps i Sideral** | IAU SOFA / IERS Conventions (GMST, LST) | $\le 10^{-6}\text{ s}$ d'error temporal |
| **Efemèrides Planetàries** | JPL DE440 / SPICE kernels | $\le 0.05^{\prime\prime}$ d'arc topocèntric |
| **Catàleg Estel·lar** | CDS/SIMBAD (Johnson V) i Gaia (G/BP−RP), fonts seleccionables | Qualitat astromètrica heterogènia, reconciliació i bandes diferenciades; controls i toleràncies al [Pas 5.1](tasques/completat/pas5.1-cataleg-estellar-simbad.md) |
| **Superfície Lunar** | NASA LRO/LOLA 8K albedo & topography | Precisió d'albedo 8-bit, libració $< 0.01^\circ$ |
| **Topografia i Elevació** | Models Digitals d'Elevació (DEM) locals | Interpolació bilineal sub-mètrica |
| **Òptica i Mesures** | Fórmules analítiques de cercle màxim i Girard | $\le 10^{-5}\text{ deg}$ d'error angular |

---

## Apèndix C — Preguntes Freqüents i Resolució d'Incidències (FAQ)

### Com puc seguir un planeta o la Lluna mentre avança el temps ràpidament?

Feu clic sobre el cos celeste o cerqueu-lo al cercador de la pestanya **Cel**. El sistema activarà immediatament el seguiment de càmera (`Seguint ✓` al HUD daurat), mantenint el cos centrat durant l'avanç temporal.

### Per què la línia de trajectòria es veu discontínua i lila?

La línia discontínua lila indica que en aquell tram l'astre està ocult darrere de les muntanyes del relleu local o sota l'horitzó. El traç es manté visible perquè pugueu anticipar exactament per on i a quina hora sortirà o es pondrà l'astre.

### Com puc saber l'hora exacta de posta de sol darrere una muntanya?

Seleccioneu el Sol i activeu la casella *Trajectòria de l'objecte*. A la cúpula 3D apareixerà una targeta compacta anomenada `↓ Posta` amb l'hora exacta del creuament del disc solar amb la carena de la muntanya.

### Com puc comprovar com es veurà una constel·lació amb la meva càmera i objectiu?

Aneu a la pestanya **Eines**, seleccioneu el mode **Càmera**, trieu el vostre sensor (ex: *Full Frame 35mm*) i la focal que voleu utilitzar (ex: *50 mm*). La pantalla mostrarà el marc de composició exacte que obtindreu a la vostra fotografia.

---

> **TerraLab3D** — Desenvolupat amb rigor científic i tecnologies web d'última generació.
