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
  uncalibrated: "Índex espacial exploratori. Calibratge independent pendent",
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
    const bortle = snapshot.bortleClass;
    const ordinal = bortle != null && Number.isInteger(bortle) ? bortle.toString()
      : bortle != null ? `${Math.floor(bortle)}–${Math.ceil(bortle)} · índex interpolat ${bortle.toFixed(1)}` : "—";
    const values = `Bortle equivalent estimat ${ordinal} · Mag límit zenital estimada ${estimate.limitingMagnitudeV.toFixed(1)} V`;
    return detail ? `${values} · ${estimate.product} · ${estimate.modelVersion} · ±${estimate.uncertaintyMag?.toFixed(1)} mag. Fotometria de catàleg aproximada si manca V.` : values;
  }
  const cause = CAUSES[estimate?.cause ?? ""] ?? "Estimació VIIRS no disponible";
  const provenance = detail && estimate?.product ? `${estimate.product} · ${estimate.modelVersion} · ` : "";
  return `${provenance}${cause} · Simulació base (sense estimació)`;
}
