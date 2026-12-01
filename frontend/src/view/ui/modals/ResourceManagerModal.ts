import { ResourceManager } from "../../../application/ResourceManager";
import type { ResourceDescriptor } from "../../../contracts/resource_manager_contracts";

export class ResourceManagerModal {
    private element: HTMLDivElement;
    private contentBox: HTMLDivElement;
    private tabsContainer: HTMLDivElement;
    private listContainer: HTMLDivElement;
    
    private unsubCatalog?: () => void;
    private unsubJobs?: () => void;
    
    private activeDomain: "sky" | "earth" = "sky";
    private activeCategorySky: string = "solar_system";
    private activeCategoryEarth: string = "elevation";
    private simbadMagnitude: number | null = null;
    private gaiaMagnitude: number | null = null;
    private pendingResourceId: string | null = null;
    
    constructor(private manager: ResourceManager) {
        this.element = document.createElement("div");
        this.element.style.cssText = `
            position: fixed;
            top: 0; left: 0; width: 100vw; height: 100vh;
            background: rgba(0, 0, 0, 0.7);
            backdrop-filter: blur(4px);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 10000;
            font-family: var(--font-family-sans, sans-serif);
        `;

        this.contentBox = document.createElement("div");
        this.contentBox.style.cssText = `
            width: 700px;
            max-width: 90vw;
            max-height: 85vh;
            background: var(--color-surface, #1a1a1a);
            border: 1px solid var(--color-border, #333);
            border-radius: 8px;
            display: flex;
            flex-direction: column;
            box-shadow: 0 10px 30px rgba(0,0,0,0.5);
            overflow: hidden;
        `;
        
        const header = document.createElement("div");
        header.style.cssText = `
            padding: 16px 20px;
            border-bottom: 1px solid var(--color-border, #333);
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: var(--color-surface-raised, #222);
        `;
        
        const title = document.createElement("h2");
        title.textContent = "Gestor de Recursos i Capes";
        title.style.cssText = "margin: 0; font-size: 16px; color: var(--color-text-bright, #fff); font-weight: 500;";
        
        const closeBtn = document.createElement("button");
        closeBtn.innerHTML = "&times;";
        closeBtn.setAttribute("aria-label", "Tanca el gestor de recursos");
        closeBtn.style.cssText = `
            background: none; border: none; color: var(--color-text-muted, #888);
            font-size: 24px; cursor: pointer; padding: 0; line-height: 1;
        `;
        closeBtn.onclick = () => this.close();
        
        header.append(title, closeBtn);

        this.tabsContainer = document.createElement("div");
        this.tabsContainer.style.cssText = `
            display: flex;
            flex-direction: column;
            background: var(--color-surface, #1a1a1a);
            border-bottom: 1px solid var(--color-border, #333);
        `;

        this.listContainer = document.createElement("div");
        this.listContainer.style.cssText = `
            flex: 1;
            overflow-y: auto;
            padding: 16px 20px;
            display: flex;
            flex-direction: column;
            gap: 16px;
        `;

        this.contentBox.append(header, this.tabsContainer, this.listContainer);
        this.element.appendChild(this.contentBox);

        this.unsubCatalog = this.manager.subscribeCatalog(() => {
            this.selectRequestedResource();
            this.renderTabs();
            this.renderList();
            this.scrollToRequestedResource();
        });
        this.unsubJobs = this.manager.subscribeJobs(() => this.renderList());
        
        this.renderTabs();
        
        this.renderList();
    }

    private formatBytes(bytes: number | null | undefined): string {
        if (!bytes) return "Mida desconeguda";
        const mb = bytes / (1024 * 1024);
        if (mb > 1024) return `${(mb / 1024).toFixed(2)} GB`;
        return `${mb.toFixed(1)} MB`;
    }

    private renderTabs(): void {
        this.tabsContainer.innerHTML = "";
        
        // 1. Pestanyes de Domini (Cel / Terra)
        const domainBar = document.createElement("div");
        domainBar.style.cssText = "display: flex; border-bottom: 1px solid var(--color-border, #333);";
        
        const domains = [
            { id: "sky", label: "CEL" },
            { id: "earth", label: "TERRA" }
        ];
        
        for (const dom of domains) {
            const btn = document.createElement("button");
            btn.textContent = dom.label;
            const isActive = this.activeDomain === dom.id;
            btn.style.cssText = `
                flex: 1; padding: 12px 16px; font-size: 13px; font-weight: 500;
                background: ${isActive ? "var(--color-surface-raised, #222)" : "transparent"};
                color: ${isActive ? "var(--color-gold, #facc15)" : "var(--color-text-muted, #888)"};
                border: none;
                border-bottom: 2px solid ${isActive ? "var(--color-gold, #facc15)" : "transparent"};
                cursor: pointer; transition: all 0.2s; outline: none;
            `;
            btn.onclick = () => {
                this.activeDomain = dom.id as "sky" | "earth";
                this.renderTabs();
                this.renderList();
            };
            domainBar.appendChild(btn);
        }
        
        // 2. Subpestanyes de Categoria
        const categoryBar = document.createElement("div");
        categoryBar.style.cssText = "display: flex; background: var(--color-surface-raised, #222); padding: 0 16px;";
        
        let categories: {id: string, label: string}[] = [];
        let activeCat = "";
        
        if (this.activeDomain === "sky") {
            categories = [
                { id: "solar_system", label: "Sistema Solar" },
                { id: "deep_sky", label: "Espai Profund" }
            ];
            activeCat = this.activeCategorySky;
        } else {
            categories = [
                { id: "elevation", label: "Elevació" },
                { id: "land_cover", label: "Raster categòric" },
                { id: "light_pollution", label: "Contaminació lluminosa" }
            ];
            activeCat = this.activeCategoryEarth;
        }
        
        for (const cat of categories) {
            const btn = document.createElement("button");
            btn.textContent = cat.label;
            const isActive = activeCat === cat.id;
            btn.style.cssText = `
                padding: 10px 16px; font-size: 12px;
                background: transparent;
                color: ${isActive ? "var(--color-text-bright, #fff)" : "var(--color-text-dim, #aaa)"};
                border: none;
                border-bottom: 2px solid ${isActive ? "var(--color-text-bright, #fff)" : "transparent"};
                cursor: pointer; transition: all 0.2s; outline: none; margin-right: 8px;
            `;
            btn.onclick = () => {
                if (this.activeDomain === "sky") this.activeCategorySky = cat.id;
                else this.activeCategoryEarth = cat.id;
                this.renderTabs();
                this.renderList();
            };
            categoryBar.appendChild(btn);
        }
        
        this.tabsContainer.append(domainBar, categoryBar);
    }

    private renderList(): void {
        this.listContainer.innerHTML = "";
        
        const descriptors = this.manager.getAllDescriptors();
        if (descriptors.length === 0) {
            const empty = document.createElement("div");
            empty.textContent = "Carregant catàleg...";
            empty.style.cssText = "color: var(--color-text-muted); text-align: center; padding: 40px;";
            this.listContainer.appendChild(empty);
            return;
        }

        const activeCat = this.activeDomain === "sky" ? this.activeCategorySky : this.activeCategoryEarth;
        const filtered = descriptors.filter(d => d.domain === this.activeDomain && d.category === activeCat);

        if (filtered.length === 0) {
            const empty = document.createElement("div");
            empty.textContent = "No hi ha recursos en aquesta categoria.";
            empty.style.cssText = "color: var(--color-text-dim); text-align: center; padding: 40px; font-size: 13px;";
            this.listContainer.appendChild(empty);
            return;
        }

        for (const desc of filtered) {
            const item = document.createElement("div");
            item.dataset.resourceId = desc.id;
            item.style.cssText = `
                border: 1px solid var(--color-border, #333);
                border-radius: 6px;
                padding: 12px;
                background: var(--color-surface-raised, #222);
                margin-bottom: 16px;
            `;

            const topRow = document.createElement("div");
            topRow.style.cssText = "display: flex; justify-content: space-between; margin-bottom: 8px;";
            
            const titleBox = document.createElement("div");
            const title = document.createElement("div");
            title.textContent = desc.name;
            title.style.cssText = "font-weight: 500; font-size: 14px; color: var(--color-text-bright, #fff);";
            
            const provider = document.createElement("div");
            provider.textContent = `${desc.provider} · Categoria: ${desc.category}`;
            provider.style.cssText = "font-size: 11px; color: var(--color-text-muted, #888); margin-top: 2px;";
            
            titleBox.append(title, provider);

            const variantStates = desc.variants.map(v => this.manager.getInstallState(desc.id, v.id));
            const localGaia = desc.id === "sky.stars.full" && this.manager.getInstallState(desc.id, "local").status === "READY";
            let globalStatus = desc.variants.length === 0 ? "REFERENCE" : "NOT_INSTALLED";
            if (variantStates.some(s => s.status === "DOWNLOADING")) globalStatus = "DOWNLOADING";
            else if (variantStates.some(s => s.status === "ERROR")) globalStatus = "ERROR";
            else if (variantStates.some(s => s.status === "READY")) globalStatus = "READY";
            if (localGaia && globalStatus !== "DOWNLOADING") globalStatus = "READY";
            
            const statusBadge = document.createElement("div");
            statusBadge.style.cssText = `
                font-size: 10px; padding: 2px 6px; border-radius: 4px;
                background: var(--color-surface-dim, #111);
                color: var(--color-text-muted, #888);
                border: 1px solid var(--color-border, #333);
                align-self: flex-start;
            `;
            statusBadge.textContent = ({
                READY: localGaia ? "Biblioteca local" : "Instal·lat",
                DOWNLOADING: "En curs",
                ERROR: "Error",
                NOT_INSTALLED: "Pendent d’instal·lar",
                REFERENCE: "Font de referència",
            } as Record<string, string>)[globalStatus] ?? globalStatus;
            if (globalStatus === "READY") {
                statusBadge.style.color = "#4ade80";
                statusBadge.style.borderColor = "#4ade80";
            } else if (globalStatus === "DOWNLOADING") {
                statusBadge.style.color = "var(--color-gold, #facc15)";
                statusBadge.style.borderColor = "var(--color-gold, #facc15)";
            } else if (globalStatus === "ERROR") {
                statusBadge.style.color = "#ff8a80";
                statusBadge.style.borderColor = "#ff8a80";
            }

            topRow.append(titleBox, statusBadge);
            item.appendChild(topRow);

            const infoBox = document.createElement("div");
            infoBox.style.cssText = "margin-bottom: 12px; font-size: 11px; color: var(--color-text-dim, #aaa); border-left: 2px solid var(--color-border); padding-left: 12px;";
            
            const infoTitle = document.createElement("div");
            infoTitle.textContent = "Informació, Citació i Llicència";
            infoTitle.style.cssText = "color: var(--color-text-muted); font-weight: 500; margin-bottom: 6px;";
            infoBox.appendChild(infoTitle);
            
            if (desc.description) {
                const descDiv = document.createElement("div");
                descDiv.style.marginBottom = "4px";
                descDiv.textContent = desc.description;
                infoBox.appendChild(descDiv);
            }
            if (desc.variants.length === 0 && desc.originalSourceUrl) {
                const reference = document.createElement("a");
                reference.href = desc.originalSourceUrl;
                reference.target = "_blank";
                reference.rel = "noopener noreferrer";
                reference.textContent = "Consulta la font original";
                infoBox.append("Aquesta font no té cap paquet integrat a TerraLab3D. ", reference);
            }
            const isViirsCatalog = desc.id === "earth.light_pollution.dvnl";
            if (desc.license && !isViirsCatalog) {
                const licDiv = document.createElement("div");
                licDiv.style.marginBottom = "4px";
                licDiv.innerHTML = `<strong>Llicència:</strong> ${desc.license}`;
                infoBox.appendChild(licDiv);
            }
            if (desc.citation && !isViirsCatalog) {
                const citDiv = document.createElement("div");
                citDiv.style.marginBottom = "4px";
                citDiv.innerHTML = `<strong>Citació:</strong> ${desc.citation}`;
                infoBox.appendChild(citDiv);
            }
            if (desc.credits && desc.credits.length > 0) {
                const creditsDiv = document.createElement("div");
                creditsDiv.style.marginBottom = "4px";
                creditsDiv.textContent = `Crèdits addicionals: ${desc.credits.join(", ")}`;
                infoBox.appendChild(creditsDiv);
            }
            item.appendChild(infoBox);

            const variantsGrid = document.createElement("div");
            variantsGrid.style.cssText = "display: flex; flex-direction: column; gap: 8px;";
            
            if (desc.id === "sky.stars.simbad") {
                this.renderSimbad(variantsGrid, desc);
            }
            if (desc.id === "sky.stars.full") {
                this.renderGaia(variantsGrid, desc);
            }
            for (const variant of desc.id === "sky.stars.simbad" ? [] : desc.variants.filter(v=>desc.id!=="sky.stars.full" || v.id!=="dr3")) {
                const variantRow = document.createElement("div");
                variantRow.style.cssText = `
                    position: relative; overflow: hidden;
                    display: flex; justify-content: space-between; align-items: center;
                    background: var(--color-surface, #1a1a1a);
                    padding: 8px; border-radius: 4px;
                    border: 1px solid var(--color-border, #333);
                `;

                const vInfo = document.createElement("div");
                vInfo.style.cssText = "display: flex; flex-direction: column; font-size: 11px;";
                
                const vTitle = document.createElement("span");
                vTitle.textContent = variant.title;
                vTitle.style.color = "var(--color-text-bright, #fff)";
                
                const vSize = document.createElement("span");
                const details = [
                    variant.format?.toUpperCase(),
                    variant.width && variant.height ? `${variant.width} × ${variant.height}` : null,
                    variant.publishedSizeLabel || this.formatBytes(variant.expectedBytes),
                ].filter((value): value is string => Boolean(value));
                vSize.textContent = details.join(" · ");
                vSize.style.color = "var(--color-text-muted, #888)";
                vSize.style.fontSize = "10px";
                
                vInfo.append(vTitle, vSize);
                if (isViirsCatalog) {
                    const variantDetails = [
                        `Llicència: ${String(variant.metadata.license || variant.metadata.licenseStatus || "no verificada")}`,
                        `Citació: ${String(variant.metadata.citation || "origen no verificat")}`,
                    ];
                    if (variant.id === "opengeohub-2024") {
                        variantDetails.push("Unitat: índex relatiu sense calibratge SQM");
                    }
                    if (variant.checksum) {
                        variantDetails.push(`${variant.checksum.algorithm.toUpperCase()} publicat: ${variant.checksum.value}`);
                    }
                    const details = document.createElement("span");
                    details.textContent = variantDetails.join(" · ");
                    details.style.cssText = "font-size: 10px; color: var(--color-text-muted, #888); max-width: 560px; overflow-wrap: anywhere;";
                    vInfo.appendChild(details);
                }
                
                const btnContainer = document.createElement("div");
                btnContainer.style.cssText = "display: flex; align-items: center; gap: 8px;";
                
                // Variant logic
                const variantState = this.manager.getInstallState(desc.id, variant.id);
                if (isViirsCatalog && typeof variantState.manifestData?.sourceSha256 === "string") {
                    const verifiedHash = document.createElement("span");
                    verifiedHash.textContent = `SHA-256 local: ${variantState.manifestData.sourceSha256}`;
                    verifiedHash.style.cssText = "font-size: 10px; color: var(--color-text-muted, #888); overflow-wrap: anywhere;";
                    vInfo.appendChild(verifiedHash);
                }
                const isThisVariantReady = variantState.status === "READY" || (localGaia && !variantStates.some(s => s.status === "DOWNLOADING"));
                const isDownloadingThis = variantState.status === "DOWNLOADING" || variantState.status === "PAUSED";
                
                if (isThisVariantReady) {
                    const readyText = document.createElement("span");
                    readyText.textContent = localGaia ? "Biblioteca local detectada" : "Instal·lat";
                    readyText.style.cssText = "font-size: 11px; color: #4ade80;";
                    
                    const deleteBtn = document.createElement("button");
                    deleteBtn.textContent = "Eliminar";
                    deleteBtn.style.cssText = "padding: 4px 8px; font-size: 11px; border-radius: 4px; cursor: pointer; border: 1px solid var(--color-border); background: transparent; color: #ff8a80; margin-left: 8px;";
                    deleteBtn.onpointerdown = () => {
                        if (confirm(`Estàs segur que vols eliminar ${desc.name} (${variant.title})?`)) {
                            this.manager.deleteResource(desc.id, variant.id);
                        }
                    };
                    
                    btnContainer.appendChild(readyText);
                    if (desc.id !== "sky.stars.full") btnContainer.appendChild(deleteBtn);
                } else if (isDownloadingThis) {
                    const job = this.manager.getJobState(`${desc.id}_${variant.id}`);
                    if (job) {
                        const hasProgress = job.progress !== null;
                        const progressValue = hasProgress ? job.progress! : 1.0;
                        
                        const pct = document.createElement("span");
                        pct.textContent = hasProgress ? `${Math.floor(job.progress! * 100)}%` : this.formatBytes(job.downloadedBytes);
                        pct.style.cssText = "font-size: 11px; color: var(--color-gold, #facc15); width: 60px; text-align: right; white-space: nowrap;";
                        btnContainer.appendChild(pct);
                        
                        const progressBar = document.createElement("div");
                        if (hasProgress) {
                            progressBar.style.cssText = `
                                position: absolute; bottom: 0; left: 0; height: 3px;
                                background: var(--color-gold, #facc15);
                                width: ${progressValue * 100}%;
                                transition: width 0.2s ease-out;
                            `;
                        } else {
                            progressBar.style.cssText = `
                                position: absolute; bottom: 0; left: 0; height: 3px;
                                background: var(--color-gold, #facc15);
                                width: 100%;
                                animation: pulse-opacity 1.5s infinite;
                            `;
                            // Afegim una animació al document si no existeix
                            if (!document.getElementById("pulse-opacity-style")) {
                                const style = document.createElement("style");
                                style.id = "pulse-opacity-style";
                                style.textContent = `@keyframes pulse-opacity { 0% { opacity: 0.3; } 50% { opacity: 1; } 100% { opacity: 0.3; } }`;
                                document.head.appendChild(style);
                            }
                        }
                        variantRow.appendChild(progressBar);
                    }
                    
                    const actionBtn = document.createElement("button");
                    actionBtn.style.cssText = "padding: 4px 8px; font-size: 11px; border-radius: 4px; cursor: pointer; border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-gold);";
                    if (variantState.status === "PAUSED") {
                        actionBtn.textContent = "Reprendre";
                        actionBtn.onpointerdown = () => this.manager.startDownload(desc.id, variant.id);
                    } else {
                        actionBtn.textContent = "Pausar";
                        actionBtn.onpointerdown = () => this.manager.pauseDownload(desc.id, variant.id);
                    }
                    
                    const cancelBtn = document.createElement("button");
                    cancelBtn.style.cssText = "padding: 4px 8px; font-size: 11px; border-radius: 4px; cursor: pointer; border: 1px solid #ff8a80; background: transparent; color: #ff8a80;";
                    cancelBtn.textContent = "Cancel·lar";
                    cancelBtn.onpointerdown = () => this.manager.cancelDownload(desc.id, variant.id);
                    
                    btnContainer.append(actionBtn, cancelBtn);
                } else if (
                    variantState.status === "VERIFYING" || variantState.status === "PROCESSING"
                ) {
                    const working = document.createElement("span");
                    working.textContent = variantState.status === "VERIFYING" ? "Verificant…" : "Processant…";
                    working.style.cssText = "font-size: 11px; color: var(--color-gold, #facc15);";
                    btnContainer.appendChild(working);
                } else {
                    const autoDownloadSupported = desc.acquisitionKind !== "EXTERNAL_FILE"
                        && desc.acquisitionKind !== "GENERATED_DATASET"
                        && (desc.acquisitionKind !== "TAP_QUERY" || (desc.id === "sky.stars.full" && variant.id === "dr3") || desc.id === "sky.stars.simbad") &&
                        (!(desc.acquisitionKind === "HTTP_BUNDLE" || desc.acquisitionKind === "STATIC_FILE") || !!variant.sourceUrl || (variant.sourceUrls && variant.sourceUrls.length > 0));
                    if (autoDownloadSupported) {
                        const dlBtn = document.createElement("button");
                        dlBtn.textContent = "Descàrrega automàtica";
                        dlBtn.style.cssText = "padding: 4px 12px; font-size: 11px; border-radius: 4px; cursor: pointer; border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-text-bright); margin-right: 8px;";
                        dlBtn.onclick = () => this.manager.startDownload(desc.id, variant.id);
                        btnContainer.appendChild(dlBtn);
                    }
                    if (desc.id === "earth.light_pollution.dvnl" && variant.id === "opengeohub-2024") {
                        const importBtn = document.createElement("button");
                        importBtn.textContent = "Importa fitxer local";
                        importBtn.style.cssText = "padding: 4px 12px; font-size: 11px; border-radius: 4px; cursor: pointer; border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-text-bright); margin-right: 8px;";
                        importBtn.onpointerdown = () => {
                            const sourcePath = window.prompt("Ruta completa del GeoTIFF OpenGeoHub/VIIRS 2024:");
                            if (sourcePath?.trim()) this.manager.importLocalResource(desc.id, variant.id, sourcePath.trim());
                        };
                        btnContainer.appendChild(importBtn);
                    }
                    const sourceHref = isViirsCatalog
                        ? (variant.id === "opengeohub-2024" ? desc.originalSourceUrl : variant.sourceUrl)
                        : (desc.originalSourceUrl || desc.directUrl);
                    if (sourceHref) {
                        const sourceBtn = document.createElement("a");
                        sourceBtn.textContent = "Font original";
                        sourceBtn.href = sourceHref;
                        sourceBtn.target = "_blank";
                        sourceBtn.style.cssText = "padding: 4px 12px; font-size: 11px; border-radius: 4px; cursor: pointer; border: 1px solid var(--color-border); background: transparent; color: var(--color-gold); text-decoration: none; display: inline-block;";
                        btnContainer.appendChild(sourceBtn);
                    }
                }

                variantRow.append(vInfo, btnContainer);
                variantsGrid.appendChild(variantRow);
            }
            
            item.appendChild(variantsGrid);
            this.listContainer.appendChild(item);
        }
    }

    public open(resourceId?: string): void {
        document.body.appendChild(this.element);
        this.pendingResourceId = resourceId ?? null;
        this.selectRequestedResource();
        this.renderTabs(); this.renderList();
        this.scrollToRequestedResource();
        this.manager.requestCatalog();
    }

    private selectRequestedResource(): void {
        if (!this.pendingResourceId) return;
        const descriptor = this.manager.getDescriptor(this.pendingResourceId);
        if (!descriptor) return;
        this.activeDomain = descriptor.domain;
        if (descriptor.domain === "sky") this.activeCategorySky = descriptor.category;
        else this.activeCategoryEarth = descriptor.category;
    }

    private scrollToRequestedResource(): void {
        if (!this.pendingResourceId || !this.element.isConnected) return;
        const card = Array.from(this.listContainer.querySelectorAll<HTMLElement>("[data-resource-id]"))
            .find(element => element.dataset.resourceId === this.pendingResourceId);
        if (card) {
            card.scrollIntoView({block:"center"});
            this.pendingResourceId = null;
        }
    }

    private renderSimbad(container: HTMLElement, descriptor: ResourceDescriptor): void {
        const variant = descriptor.variants[0];
        if (!variant) return;
        const state = this.manager.getInstallState(descriptor.id, variant.id);
        const active = ["QUEUED", "DOWNLOADING", "VERIFYING", "PROCESSING"].includes(state.status);
        const limit = Number(state.manifestData?.magnitudeLimit ?? 6.5);
        const row = document.createElement("div");
        row.style.cssText = "display:flex;flex-direction:column;gap:8px;font-size:12px;";
        const label = document.createElement("label");
        label.textContent = "Magnitud V màxima: ";
        const input = document.createElement("input");
        input.type = "number"; input.min = "-27"; input.max = "100"; input.step = "any";
        input.style.cssText = "width:90px;padding:4px 8px;border:1px solid var(--color-border);border-radius:4px;background:var(--color-surface);color:var(--color-text-bright);font:inherit;";
        input.setAttribute("aria-label", "Magnitud V màxima SIMBAD");
        input.value = String(this.simbadMagnitude ?? state.manifestData?.requestedMagnitudeLimit ?? 8);
        input.disabled = active;
        input.oninput = () => { this.simbadMagnitude = input.valueAsNumber; };
        label.appendChild(input);
        const status = document.createElement("div");
        status.textContent = state.manifestData?.starCount
            ? `Biblioteca completa fins a V ≤ ${limit.toLocaleString("ca")} · ${Number(state.manifestData.starCount).toLocaleString("ca")} registres`
            : "Inclou totes les estrelles més brillants que el límit escollit. El Sol és a Sistema Solar.";
        const detail = document.createElement("div");
        detail.textContent = state.error || this.manager.getJobState(`${descriptor.id}_${variant.id}`)?.currentFile ||
            "Els lots verificats es conserven en pausar. Augmentar el límit afegeix només l’interval pendent.";
        const controls = document.createElement("div");
        const button = document.createElement("button");
        const buttonStyle = "padding:5px 10px;margin-right:8px;font:inherit;border:1px solid var(--color-border);border-radius:4px;background:var(--color-surface);color:var(--color-text-bright);cursor:pointer;";
        button.style.cssText = buttonStyle;
        button.textContent = active ? "Pausar" : state.status === "PAUSED" ? "Reprendre per lots" : "Descarrega per lots";
        button.onclick = () => {
            if (active) this.manager.pauseDownload(descriptor.id,variant.id);
            else if (input.checkValidity() && Number.isFinite(input.valueAsNumber)) {
                this.manager.startDownload(descriptor.id,variant.id,input.valueAsNumber);
            } else input.reportValidity();
        };
        controls.appendChild(button);
        if (!active && state.status !== "PAUSED" && state.manifestData?.starCount !== undefined) {
            const remove = document.createElement("button");
            remove.style.cssText = buttonStyle + "color:#ff8a80;";
            remove.textContent = "Eliminar";
            remove.onclick = () => {
                if (confirm("Voleu eliminar la biblioteca SIMBAD local i el snapshot anterior?")) {
                    this.manager.deleteResource(descriptor.id,variant.id);
                }
            };
            controls.appendChild(remove);
        }
        if (active || state.status === "PAUSED") {
            const cancel = document.createElement("button");
            cancel.style.cssText = buttonStyle + "color:#ff8a80;";
            cancel.textContent = "Cancel·lar";
            cancel.onclick = () => this.manager.cancelDownload(descriptor.id,variant.id);
            controls.appendChild(cancel);
        }
        row.append(label,status,detail,controls);
        container.appendChild(row);
    }

    private renderGaia(container: HTMLElement, descriptor: ResourceDescriptor): void {
        const state = this.manager.getInstallState(descriptor.id,"dr3");
        const local = this.manager.getInstallState(descriptor.id,"local");
        const manifest = [local.manifestData,state.manifestData].filter(value => value?.starCount)
            .sort((a,b) => Number(b?.magnitudeLimit ?? -Infinity)-Number(a?.magnitudeLimit ?? -Infinity))[0];
        const active = ["QUEUED","DOWNLOADING","VERIFYING","PROCESSING"].includes(state.status);
        const style = "padding:5px 10px;margin-right:8px;font:inherit;border:1px solid var(--color-border);border-radius:4px;background:var(--color-surface);color:var(--color-text-bright);cursor:pointer;";
        const row = document.createElement("div");
        row.style.cssText = "display:flex;flex-direction:column;gap:8px;font-size:12px;";
        const description = document.createElement("div");
        description.textContent = manifest?.starCount
            ? `${Number(manifest.starCount).toLocaleString("ca")} registres declarats · ${Number(manifest.tileCount ?? 0).toLocaleString("ca")} tessel·les locals · fins a G=${manifest.magnitudeLimit ?? "?"}`
            : "Biblioteca Gaia no verificada. Verifiqueu els fitxers locals o baixeu els intervals que falten.";
        const base = document.createElement("div");
        base.textContent = "El general és una base de càrrega; les tessel·les locals aporten la profunditat del camp. G no és Johnson V.";
        base.style.color = "var(--color-text-muted)";
        const label = document.createElement("label"); label.textContent = "Magnitud G màxima: ";
        const input = document.createElement("input");
        input.type = "number"; input.min = "-27"; input.max = "100"; input.step = "any";
        input.setAttribute("aria-label","Magnitud G màxima Gaia");
        input.style.cssText = "width:90px;padding:4px 8px;border:1px solid var(--color-border);border-radius:4px;background:var(--color-surface);color:var(--color-text-bright);font:inherit;";
        input.value = String(this.gaiaMagnitude ?? state.manifestData?.requestedMagnitudeLimit ?? manifest?.magnitudeLimit ?? 15);
        input.disabled = active; input.oninput = () => {this.gaiaMagnitude = input.valueAsNumber;}; label.appendChild(input);
        const detail = document.createElement("div"); detail.setAttribute("role","status");
        detail.textContent = (["No hi ha adquirent per TAP_QUERY","No hi ha acquirer per TAP_QUERY"].includes(state.error ?? "")
            ? "L'intent anterior va fallar. Podeu tornar a iniciar la descàrrega per lots."
            : state.error) || this.manager.getJobState(`${descriptor.id}_dr3`)?.currentFile ||
            "Només s'adquireixen regions i intervals pendents. Reduir l'objectiu no esborra dades ja instal·lades.";
        const controls = document.createElement("div");
        const download = document.createElement("button"); download.style.cssText = style;
        download.textContent = active ? "Pausar" : state.status === "PAUSED" ? "Reprendre per lots" : "Descarrega per lots";
        download.onclick = () => {
            if (active) this.manager.pauseDownload(descriptor.id,"dr3");
            else if (input.checkValidity() && Number.isFinite(input.valueAsNumber)) this.manager.startDownload(descriptor.id,"dr3",input.valueAsNumber);
            else input.reportValidity();
        };
        const verify = document.createElement("button"); verify.style.cssText = style;
        verify.textContent = "Verifica biblioteca local"; verify.disabled = active;
        verify.onclick = () => this.manager.requestCatalog(true);
        controls.append(download,verify);
        if (active || state.status === "PAUSED") {
            const cancel = document.createElement("button"); cancel.style.cssText = style + "color:#ff8a80;";
            cancel.textContent = "Cancel·lar"; cancel.onclick = () => this.manager.cancelDownload(descriptor.id,"dr3");
            controls.appendChild(cancel);
        } else if (local.status === "READY" || state.status === "READY") {
            const remove = document.createElement("button"); remove.style.cssText = style + "color:#ff8a80;";
            remove.textContent = "Eliminar instal·lació activa";
            remove.onclick = () => { if (confirm("Voleu eliminar el general i les tessel·les Gaia de la instal·lació activa?")) this.manager.deleteResource(descriptor.id,"dr3"); };
            controls.appendChild(remove);
        }
        row.append(description,base,label,detail,controls); container.appendChild(row);
    }

    public close(): void {
        this.pendingResourceId = null;
        this.element.remove();
    }

    public dispose(): void {
        this.element.remove();
        this.unsubCatalog?.();
        this.unsubJobs?.();
    }
}
