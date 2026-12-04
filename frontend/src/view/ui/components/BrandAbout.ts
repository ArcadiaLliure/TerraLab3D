export const BRAND_COPYRIGHT = "© 2026 Manel González Pérez · Identitat visual de TerraLab3D";

export function createBrandDialog(): HTMLDialogElement {
  const dialog = document.createElement("dialog");
  dialog.className = "brand-about";
  dialog.setAttribute("aria-labelledby", "brand-about-title");

  const title = document.createElement("h2");
  title.id = "brand-about-title";
  title.textContent = "Quant a TerraLab3D";
  const logo = document.createElement("img");
  logo.src = "/brand/logo-horizontal.svg";
  logo.alt = "";
  logo.width = 630;
  logo.height = 130;

  const description = document.createElement("p");
  description.textContent = "Explora el cel i el relleu des de la ubicació i l’hora que triïs.";
  const notice = document.createElement("small");
  notice.textContent = BRAND_COPYRIGHT;
  const form = document.createElement("form");
  form.method = "dialog";
  const close = document.createElement("button");
  close.type = "submit";
  close.textContent = "Tanca";
  form.append(close);
  dialog.append(title, logo, description, notice, form);
  return dialog;
}
