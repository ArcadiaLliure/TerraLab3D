/**
 * Collision sampler for a persistent coarse DEM mesh plus retained streamed
 * detail chunks. Newer chunks win where they have valid coverage; older
 * chunks and finally the long-range resident mesh provide spatial fallback.
 */

import * as THREE from "three";
import type { GroundSample, TerrainSampler } from "../../../contracts/TerrainSampler";
import {
  TechnicalTerrainSampler,
  type TerrainNavigationSampling,
} from "./TechnicalTerrainSampler";

export interface TerrainDetailLayer {
  readonly contentKey: string;
  readonly mesh: THREE.Mesh;
  readonly sampling: TerrainNavigationSampling | null;
  readonly tileSpanM?: number;
}

interface DetailSamplerEntry {
  readonly mesh: THREE.Mesh;
  readonly sampler: TechnicalTerrainSampler;
}

export class LayeredTerrainSampler implements TerrainSampler {
  private readonly base = new TechnicalTerrainSampler();
  private details = new Map<string, DetailSamplerEntry>();
  private detailSamplers: readonly DetailSamplerEntry[] = [];
  private tileEntries = new Map<string, DetailSamplerEntry>();
  private tileLevels: readonly [number, Map<string, DetailSamplerEntry & { spacing: number }>][] | null = null;

  setBaseTerrain(mesh: THREE.Mesh, sampling?: TerrainNavigationSampling | null): void {
    this.tileEntries.clear();
    this.tileLevels = null;
    this.base.setTerrainMesh(mesh, sampling);
  }

  setTiles(layers: readonly TerrainDetailLayer[]): void {
    const entries = new Map<string, DetailSamplerEntry>();
    const levels = new Map<number, Map<string, DetailSamplerEntry & { spacing: number }>>();
    for (const { contentKey, mesh, sampling, tileSpanM } of layers) {
      if (!tileSpanM || !sampling) continue;
      const previous = this.tileEntries.get(contentKey);
      const sampler = previous?.mesh === mesh ? previous.sampler : new TechnicalTerrainSampler();
      if (previous?.mesh !== mesh) sampler.setTerrainMesh(mesh, sampling);
      entries.set(contentKey, { mesh, sampler });
      const index = levels.get(tileSpanM) ?? new Map();
      index.set(`${(sampling.centerEastM ?? 0) / tileSpanM}/${(sampling.centerNorthM ?? 0) / tileSpanM}`, {
        mesh, sampler, spacing: tileSpanM / (sampling.nearAxisM.length - 1),
      });
      levels.set(tileSpanM, index);
    }
    this.tileEntries = entries;
    this.tileLevels = [...levels.entries()].sort((a, b) => a[0] - b[0]);
  }

  setDetailTerrain(mesh: THREE.Mesh | null, sampling?: TerrainNavigationSampling | null): void {
    if (!mesh) {
      this.details.clear();
      this.detailSamplers = [];
      return;
    }
    this.setDetailTerrains([{ contentKey: "legacy-detail", mesh, sampling: sampling ?? null }]);
  }

  /** Reuse collision samplers for chunks that remain resident in the GPU cache. */
  setDetailTerrains(layers: readonly TerrainDetailLayer[]): void {
    const next = new Map<string, DetailSamplerEntry>();
    for (const layer of layers) {
      const existing = this.details.get(layer.contentKey);
      if (existing?.mesh === layer.mesh) {
        next.set(layer.contentKey, existing);
        continue;
      }
      const sampler = new TechnicalTerrainSampler();
      sampler.setTerrainMesh(layer.mesh, layer.sampling);
      next.set(layer.contentKey, { mesh: layer.mesh, sampler });
    }
    this.details = next;
    this.detailSamplers = Array.from(next.values());
  }

  isReady(): boolean {
    if (this.tileLevels) return this.tileLevels.length > 0;
    return this.base.isReady();
  }

  sampleGround(eastM: number, northM: number, referenceUpM?: number): GroundSample | null {
    if (this.tileLevels) {
      for (const [span, tiles] of this.tileLevels) {
        const key = `${Math.floor(eastM / span)}/${Math.floor(northM / span)}`;
        const ground = tiles.get(key)?.sampler.sampleGround(eastM, northM, referenceUpM);
        if (ground) return ground;
      }
      return null;
    }
    for (let index = this.detailSamplers.length - 1; index >= 0; index--) {
      const entry = this.detailSamplers[index]!;
      if (!entry.mesh.visible) continue;
      const detailSample = entry.sampler.sampleGround(
        eastM,
        northM,
        referenceUpM,
      );
      if (detailSample) return detailSample;
    }
    return this.base.sampleGround(eastM, northM, referenceUpM);
  }

  sampleLandingGround(eastM: number, northM: number): GroundSample | null {
    if (!this.tileLevels) return this.sampleGround(eastM, northM);
    for (const [span, tiles] of this.tileLevels) {
      const tile = tiles.get(`${Math.floor(eastM / span)}/${Math.floor(northM / span)}`);
      if (!tile?.mesh.visible || tile.spacing > 10) continue;
      const ground = tile.sampler.sampleGround(eastM, northM);
      if (ground) return ground;
    }
    return null;
  }
}
