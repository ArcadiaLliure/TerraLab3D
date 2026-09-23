import { ResourceManagerModal } from "../view/ui/modals/ResourceManagerModal";
import type { ResourceManager } from "../application/ResourceManager";
import type { ResourceDescriptor } from "../contracts/resource_manager_contracts";

const descriptor: ResourceDescriptor = {
  id: "earth.light_pollution.dvnl",
  name: "Llums nocturns VIIRS",
  description: "Font 2024 i variant antiga",
  domain: "earth",
  category: "light_pollution",
  provider: "Fonts VIIRS; consulteu la variant",
  acquisitionKind: "STATIC_FILE",
  citation: "Citació segons la variant",
  license: "Llicència segons la variant",
  originalSourceUrl: "https://zenodo.org/records/17294744",
  directUrl: null,
  credits: [], dependencies: [], metadata: {},
  variants: [
    {
      id: "opengeohub-2024", title: "OpenGeoHub 2024", sourceUrl: "https://zenodo.org/official.tif?download=1",
      expectedBytes: 63713625, checksum: { algorithm: "md5", value: "0b976892d40c2d0d99177c727289eaf2" },
      metadata: { license: "CC BY 4.0", citation: "Hengl, T. (2025). DOI 10.5281/zenodo.17294744" },
    },
    {
      id: "legacy-local", title: "EOG antic", sourceUrl: null,
      metadata: { licenseStatus: "termes EOG; sense CC BY 4.0 heretada", citation: "Origen local antic no verificat" },
    },
  ],
};

let ready = true;
let imported: [string, string, string] | null = null;
const manager = {
  requestCatalog: () => {},
  subscribeCatalog: () => () => {},
  subscribeJobs: () => () => {},
  getAllDescriptors: () => [descriptor],
  getInstallState: (_resourceId: string, variantId: string) => ({
    status: ready && variantId === "opengeohub-2024" ? "READY" : "NOT_INSTALLED",
    variantId, downloadedBytes: 0, verifiedAt: null, error: null,
    manifestData: ready && variantId === "opengeohub-2024" ? { sourceSha256: "sha256-local-test" } : null,
  }),
  getJobState: () => undefined,
  importLocalResource: (resourceId: string, variantId: string, sourcePath: string) => {
    imported = [resourceId, variantId, sourcePath];
  },
} as unknown as ResourceManager;

function clickButton(label: string): void {
  const button = Array.from(document.querySelectorAll("button")).find((item) => item.textContent === label);
  if (!button) throw new Error(`No hi ha el botó ${label}`);
  button.click();
}

const modal = new ResourceManagerModal(manager);
modal.open();
clickButton("TERRA");
clickButton("Contaminació lluminosa");
let text = document.body.textContent || "";
for (const expected of ["Llums nocturns VIIRS", "CC BY 4.0", "0b976892d40c2d0d99177c727289eaf2", "SHA-256 local: sha256-local-test", "termes EOG; sense CC BY 4.0 heretada"]) {
  if (!text.includes(expected)) throw new Error(`Falta a la targeta: ${expected}`);
}
if (text.includes("Llicència: Llicència segons la variant")) throw new Error("La llicència genèrica no s'hauria de mostrar com a font");
const originalLinks = Array.from(document.querySelectorAll("a")).filter((item) => item.textContent === "Font original");
if (originalLinks.length !== 0) throw new Error("No cal mostrar un enllaç de baixada quan la font ja està preparada");

ready = false;
clickButton("Contaminació lluminosa");
const availableLinks = Array.from(document.querySelectorAll("a")).filter((item) => item.textContent === "Font original");
if (availableLinks.length !== 1 || !availableLinks[0]!.href.includes("zenodo.org/records/17294744")) {
  throw new Error("La variant local antiga no ha d'heretar l'enllaç OpenGeoHub");
}
window.prompt = () => "C:\\dades\\viirs2024.tif";
const importButton = Array.from(document.querySelectorAll("button")).find((item) => item.textContent === "Importa fitxer local");
if (!importButton) throw new Error("Falta el botó d'importació");
importButton.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
if (!imported || imported[0] !== descriptor.id || imported[1] !== "opengeohub-2024" || imported[2] !== "C:\\dades\\viirs2024.tif") {
  throw new Error("La importació no ha transmès la variant i la ruta esperades");
}
modal.dispose();
(window as typeof window & { viirsCardTestPassed?: boolean }).viirsCardTestPassed = true;
