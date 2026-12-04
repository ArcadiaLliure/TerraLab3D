# Pas 1.1 — Identitat visual i captures de l’escena

> **Estat:** completat. **Estat funcional:** observable. **Origen:** incorporació del kit aprovat per Manel a `best_today`. **Abast vigent:** icones, finestra «Quant a», atribució del kit i exportació visual de l’escena.

## Descripció funcional

La pestanya mostra la icona oficial. El botó TerraLab de la barra superior obre «Quant a TerraLab3D» amb el logotip horitzontal i l’avís de drets de la marca. **Eines → Captura de l’escena** desa un PNG sense panells ni HUD, amb marca d’aigua opcional i desactivada inicialment. El manifest web enllaça les icones de 192 i 512 px.

## Fonts a consultar

- [Kit de marca](../../../assets/brand/README.md): originals aportats per Manel i consultats abans de la integració.
- [Manual §1](../../MANUAL.md#1-pròleg-i-arquitectura-de-la-interfície): controls i recorregut d’usuari.

## Objectiu

Fer reconeixible el projecte sense ocupar els controls del simulador i permetre compartir una captura neta o identificada amb la marca.

## Dependències

**Depèn de:**
- [Pas 1 — Entorn 3D executable](pas1.md).

**En depenen:**
- Cap pas aprovat.

## Codi existent a reutilitzar

- **Repositori actual:** [Shell](../../../frontend/src/view/ui/Shell.ts), [empaquetador](../../../backend/src/terralab3d/infrastructure/bundler.py) i la sortida de [ThreeSceneHostImpl](../../../frontend/src/view/three/ThreeSceneHostImpl.ts).
- **Projectes de referència externs:** no aplicable; no s’incorpora codi extern ni una llicència nova.

## Flux tècnic

L’arrencada copia a `dist/brand` només els recursos que carrega la interfície i el manifest. La captura copia el canvas WebGL en el mateix torn que es genera el fotograma, conserva la resolució i compon, si s’ha triat, la marca blanca sobre una placa translúcida en un canvas separat. La sortida és un PNG descarregat localment.

## Errors, cancel·lació i recursos

Esc i el botó «Tanca» tanquen el diàleg i retornen el focus al botó d’origen. L’exportació informa d’errors, no permet dues captures simultànies i allibera l’URL temporal. No manté una còpia del framebuffer durant el renderitzat normal.

## Tasques

- [x] Arxivar els originals i acreditar la identitat visual al README.
- [x] Afegir favicon, isotip, «Quant a» i manifest amb les icones del kit.
- [x] Integrar la captura PNG de l’escena amb marca d’aigua opcional i actualitzar el manual.

## Criteri de sortida

A l’arrencada oficial es carreguen els recursos de marca des del servidor local. «Quant a» és accessible amb teclat. Les dues opcions de captura descarreguen PNG amb la mateixa resolució i només l’opció marcada incorpora el logotip.

## Proves i evidències obligatòries

- [x] Verificar la selecció de recursos copiats a la distribució amb `test_bundler_freshness.py`.
- [x] Verificar a Chromium el favicon, el manifest, el diàleg al teclat i en pantalla estreta i les dues descàrregues, inclosa la regió de píxels de la marca. [Evidències de marca](../../evidencies/pas1.1/README.md).

## Fora d'abast

Execució fora de línia, empaquetament natiu, exportació científica (FITS o dades radiomètriques), captura de la interfície o alteració de llicències.

## Instrucció per a Codex

Conserva `assets/brand/` com a font única dels originals. No afegeixis sobrecost per fotograma a la captura ni canviïs la llicència del codi quan actualitzis les variants de marca.

## Treball pendent

Cap dins de l’abast verificat.
