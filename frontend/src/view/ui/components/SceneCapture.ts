/** Exporta només l'escena 3D del fotograma actual, sense la interfície ni metadades. */
export async function downloadSceneCapture(
  source: HTMLCanvasElement,
  render: () => void,
  watermark: boolean,
): Promise<void> {
  const capture = document.createElement("canvas");
  capture.width = source.width;
  capture.height = source.height;
  const context = capture.getContext("2d");
  if (!context || !capture.width || !capture.height) throw new Error("Escena no disponible");

  // Copiem el framebuffer en el mateix torn en què es dibuixa, sense retenir-lo
  // a cada fotograma i abans d'esperar la càrrega de l'isotip de la marca.
  render();
  context.drawImage(source, 0, 0);
  if (watermark) {
    const mark = new Image();
    mark.src = "/brand/monocromo-blanco.svg";
    await mark.decode();
    const shortest = Math.min(capture.width, capture.height);
    const padding = Math.max(2, Math.round(shortest * 0.012));
    const width = Math.max(1, Math.round(shortest * 0.17));
    const height = width * mark.naturalHeight / mark.naturalWidth;
    const x = capture.width - width - 3 * padding;
    const y = capture.height - height - 3 * padding;
    context.fillStyle = "rgba(2,4,10,0.64)";
    context.fillRect(x, y, width + 2 * padding, height + 2 * padding);
    context.drawImage(mark, x + padding, y + padding, width, height);
  }

  const file = await new Promise<Blob>((resolve, reject) => {
    capture.toBlob(result => result ? resolve(result) : reject(new Error("No s’ha pogut generar el PNG")), "image/png");
  });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = watermark ? "terralab3d-amb-marca.png" : "terralab3d.png";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
