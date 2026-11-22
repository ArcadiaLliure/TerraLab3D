import type { SkyEnvironmentSnapshot } from "../../contracts/sky_environment_contracts";

const CAUSES: Readonly<Record<string, string>> = {
  pending: "Consultant VIIRS…",
  not_installed: "Recurs VIIRS 2024 no instal·lat",
  resource_not_ready: "Recurs VIIRS 2024 encara no preparat",
  unsupported_variant: "Variant VIIRS incompatible",
  invalid_resource: "Fitxer o manifest VIIRS invàlid",
  out_of_coverage: "Entorn fora de l’àrea coberta per VIIRS",
  nodata: "Cel·la de l’observador sense dades VIIRS",
  insufficient_coverage: "Cobertura VIIRS insuficient a l’entorn",
};

export function lightPollutionStatus(snapshot: SkyEnvironmentSnapshot, detail = false): string {
  if (!snapshot.lightPollutionEnabled) return "Simulació sense contaminació artificial";
  if (snapshot.lightPollutionMode !== "automatic") {
    if (snapshot.lightPollutionMode === "magnitude" && detail) {
      return `Bortle equivalent aproximat: ${snapshot.bortleClass?.toFixed(1) ?? "—"}`;
    }
    return `Bortle ${snapshot.bortleClass?.toFixed(1) ?? "—"} · Mag límit: ${snapshot.visibility.zenithMagnitudeLimit.toFixed(1)}`;
  }
  const estimate = snapshot.automaticEstimate;
  if (snapshot.lightPollutionSource === "dataset" && estimate?.limitingMagnitudeV != null) {
    const bortle = snapshot.bortleClass?.toFixed(1) ?? "—";
    const zenith = `magnitud límit zenital aproximada ${estimate.limitingMagnitudeV.toFixed(2)} V`;
    const values = `Bortle equivalent estimat ${bortle} · ${zenith}`;
    const quality = estimate.heuristic ? "Model heurístic, no calibrat" : "Model calibrat";
    return detail ? `${values} · ${estimate.product} · ${quality}` : `${values} · ${quality}`;
  }
  const cause = CAUSES[estimate?.cause ?? ""] ?? "Estimació VIIRS no disponible";
  const provenance = detail && estimate?.product ? `${estimate.product} · ${estimate.modelVersion} · ` : "";
  return `${provenance}${cause} · Simulació base (sense estimació)`;
}
