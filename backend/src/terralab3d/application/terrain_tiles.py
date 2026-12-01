"""Persistent DEM quadtree in the observer's local metric frame."""

from __future__ import annotations

import asyncio
import heapq
import logging
import math
import threading
from collections import OrderedDict
from dataclasses import dataclass
from typing import Awaitable, Callable

import numpy as np

from terralab3d.application.terrain_mesh_builder import TerrainMeshBuilder, _grid_indices, _normalise
from terralab3d.domain.horizon.models import EARTH_RADIUS_M, HorizonRequest
from terralab3d.infrastructure.adapters.dem.adapter import DemSamplingCancelled


log = logging.getLogger(__name__)
TILE_SIZE_M = 320
TILE_SEGMENTS = 32
LEAF_BUDGET = 172
TILE_CACHE_SIZE = 448


@dataclass(frozen=True, order=True, slots=True)
class Tile:
    level: int
    x: int
    y: int

    @property
    def span(self) -> int:
        return TILE_SIZE_M << self.level

    @property
    def segments(self) -> int:
        return 64 if self.level <= 3 else TILE_SEGMENTS

    @property
    def key(self) -> str:
        return f"{self.level}/{self.x}/{self.y}"

    @property
    def children(self) -> tuple[Tile, ...]:
        return tuple(Tile(self.level - 1, self.x * 2 + x, self.y * 2 + y)
                     for y in range(2) for x in range(2))

    def distance(self, east: float, north: float) -> float:
        span = self.span
        dx = max(self.x * span - east, east - (self.x + 1) * span, 0)
        dy = max(self.y * span - north, north - (self.y + 1) * span, 0)
        return math.hypot(dx, dy)


def plan_tiles(
    east: float, north: float, clearance: float, radius: float, fov: float,
) -> tuple[tuple[Tile, ...], frozenset[Tile]]:
    """Prioritize projected sample spacing under a fixed visible tile budget."""
    level = max(0, math.ceil(math.log2(radius / (3 * TILE_SIZE_M))))
    span = TILE_SIZE_M << level
    roots = tuple(Tile(level, x, y)
                  for y in range(math.floor((north - radius) / span), math.floor((north + radius) / span) + 1)
                  for x in range(math.floor((east - radius) / span), math.floor((east + radius) / span) + 1)
                  if Tile(level, x, y).distance(east, north) < radius)
    aperture = math.tan(math.radians(max(25, min(120, fov))) / 2)
    screen_scale = 960 / (2 * aperture)
    focus_distance = min(8000, 11000 * aperture)

    def score(tile: Tile) -> float:
        distance = tile.distance(east, north)
        # Leave room in the tile budget for the ground being approached.
        # Large distant tiles otherwise consume it before the foreground splits.
        return tile.span / TILE_SEGMENTS * screen_scale / (
            math.hypot(distance, max(25, clearance)) * (1 + distance / focus_distance) ** 0.7
        )

    heap = [(-score(tile), tile) for tile in roots]
    heapq.heapify(heap)
    splits: set[Tile] = set()
    leaves = len(roots)
    while heap and leaves + 3 <= LEAF_BUDGET:
        negative_score, tile = heapq.heappop(heap)
        if negative_score > -2.5 or tile.level == 0 or tile.distance(east, north) >= radius:
            continue
        splits.add(tile)
        leaves += 3
        for child in tile.children:
            heapq.heappush(heap, (-score(child), child))
    return roots, frozenset(splits)


def _tile_mesh(
    tile: Tile, positions: np.ndarray, valid: np.ndarray,
) -> tuple[dict[str, object], bytes, np.ndarray]:
    # Input includes a one-cell halo so neighbouring tiles of the same level
    # agree on the normals along their shared border.
    spacing = tile.span / tile.segments
    grid = positions[1:-1, 1:-1].reshape(-1, 3).copy()
    mask = valid[1:-1, 1:-1]
    count = tile.segments + 1
    axis = np.arange(count) * spacing
    grid[:, 0] = tile.x * tile.span + np.tile(axis, count)
    grid[:, 2] = -(tile.y * tile.span + np.repeat(axis, count))
    # Use a one-sided derivative at a genuine DEM boundary instead of
    # differentiating against a made-up height outside the provider.
    heights = positions[..., 1]
    center = heights[1:-1, 1:-1]
    west, east = valid[1:-1, :-2], valid[1:-1, 2:]
    south, north = valid[:-2, 1:-1], valid[2:, 1:-1]
    gradient_east = (np.where(east, heights[1:-1, 2:], center) - np.where(west, heights[1:-1, :-2], center))
    gradient_north = (np.where(north, heights[2:, 1:-1], center) - np.where(south, heights[:-2, 1:-1], center))
    gradient_east /= spacing * (1 + (east & west))
    gradient_north /= spacing * (1 + (north & south))
    normals = _normalise(np.stack((-gradient_east, np.ones_like(center), gradient_north), axis=-1), mask).reshape(-1, 3)
    faces = _grid_indices(mask, wrap_columns=False)
    active = mask[:-1, :-1] & mask[1:, :-1] & mask[:-1, 1:] & mask[1:, 1:]
    grid_faces = int(faces.size)
    if grid_faces:
        # Skirts close T-junctions between differing levels. They are kept
        # below the surface and excluded from collision and picking.
        ids = np.arange(count * count).reshape(count, count)
        border = np.concatenate((ids[0, :-1], ids[:-1, -1], ids[-1, :0:-1], ids[:0:-1, 0]))
        end = np.roll(border, -1)
        live = np.zeros(count * count, dtype=bool)
        live[faces] = True
        valid_edge = live[border] & live[end]
        lower = grid[border].copy()
        lower[:, 1] -= max(8.0, spacing * 2)
        lower_ids = np.arange(border.size) + grid.shape[0]
        next_lower = np.roll(lower_ids, -1)
        skirts = np.column_stack((border, end, lower_ids, end, next_lower, lower_ids))
        # Draw the skirt from either side, including opposite-facing cliffs.
        skirts = skirts[valid_edge].reshape(-1, 3)
        faces = np.concatenate((faces, skirts.ravel(), skirts[:, ::-1].ravel()))
        grid = np.concatenate((grid, lower))
        normals = np.concatenate((normals, normals[border]))
    parts = (np.asarray(grid, dtype="<f4"), np.asarray(normals, dtype="<f4"), np.asarray(faces, dtype="<u4"))
    layout = {}
    offset = 0
    for name, part in zip(("position", "normal", "index"), parts, strict=True):
        layout[name] = {"offset": offset, "length": part.nbytes}
        offset += part.nbytes
    return {
        "vertexCount": len(grid), "indexCount": int(faces.size), "surfaceIndexCount": grid_faces,
        "bufferLayout": layout, "tileKey": tile.key, "spanM": tile.span, "gridSize": count,
        "minEastM": tile.x * tile.span, "minNorthM": tile.y * tile.span,
    }, b"".join(part.tobytes() for part in parts), active


class TerrainTileStream:
    def __init__(
        self, builder: TerrainMeshBuilder,
        publish: Callable[[str, str, dict[str, object], bytes], Awaitable[None]],
        send: Callable[[dict[str, object]], Awaitable[None]],
    ) -> None:
        self.builder = builder
        self.publish = publish
        self.send = send
        self.task: asyncio.Task[None] | None = None
        self.cancel = threading.Event()
        self.cache: OrderedDict[Tile, tuple[dict[str, object], bytes, np.ndarray]] = OrderedDict()
        self.layout: dict[str, object] | None = None
        self.status: dict[str, object] | None = None
        self.request: HorizonRequest | None = None
        self.view: tuple[float, float, float, float, float] | None = None
        self.generation = 0

    def stop(self, *, reset: bool) -> None:
        self.cancel.set()
        self.cancel = threading.Event()
        self.view = None
        self.task = None
        if reset:
            self.cache.clear()
            self.layout = self.status = None
            self.request = None

    def update(
        self, request: HorizonRequest, east: float, north: float, clearance: float, radius: float, fov: float,
    ) -> None:
        current = self.view
        if self.request and (
            self.request.observer_generation != request.observer_generation
            or self.request.settings.effective_earth_radius_factor != request.settings.effective_earth_radius_factor
            or self.request.settings.atmospheric_refraction_enabled != request.settings.atmospheric_refraction_enabled
        ):
            self.stop(reset=True)
            current = None
        self.request = request
        if current and (
            math.hypot(east - current[0], north - current[1]) < min(220, max(60, clearance * 0.06))
            and abs(clearance - current[2]) < max(50, clearance * 0.12)
            and abs(radius - current[3]) < 500
            and abs(fov - current[4]) < 2.0
        ):
            return
        self.view = east, north, clearance, radius, fov
        if self.task is None or self.task.done():
            self.generation += 1
            self.task = asyncio.create_task(self._load(request, self.cancel, self.generation))

    def _build(
        self, request: HorizonRequest, tiles: list[Tile], cancel: threading.Event,
    ) -> list[tuple[dict[str, object], bytes, np.ndarray]]:
        effective_radius = EARTH_RADIUS_M * (
            request.settings.effective_earth_radius_factor if request.settings.atmospheric_refraction_enabled else 1.0
        )
        results = {}
        for segments in (32, 64):
            overview = 60.0 if segments == 32 else None
            size = segments + 3
            coordinates = np.arange(-1, segments + 2)
            group = [tile for tile in tiles if (tile.level >= 4) == (overview is not None)]
            if not group:
                continue
            east = np.stack([tile.x * tile.span + coordinates * (tile.span / segments)
                             for tile in group])[:, None, :]
            north = np.stack([tile.y * tile.span + coordinates * (tile.span / segments)
                              for tile in group])[:, :, None]
            sampled, valid = self.builder._sample_positions(
                request, np.broadcast_to(east, (len(group), size, size)),
                np.broadcast_to(north, (len(group), size, size)),
                float(request.terrain_elevation_m or 0.0), effective_radius, cancel,
                visual_overview_m=overview,
            )
            for tile, points, mask in zip(
                group, sampled.reshape(-1, size, size, 3), valid.reshape(-1, size, size), strict=True,
            ):
                results[tile] = _tile_mesh(tile, points, mask)
        return [results[tile] for tile in tiles]

    async def _load(self, request: HorizonRequest, cancel: threading.Event, generation: int) -> None:
        try:
            while not cancel.is_set() and self.view is not None:
                view = self.view
                east, north, _, radius, _ = view
                roots, splits = plan_tiles(*view)
                required = set(roots)
                for tile in splits:
                    required.update(tile.children)
                visible: list[Tile] = []
                missing: set[Tile] = set()

                def visit(tile: Tile) -> None:
                    if tile in splits:
                        children = tile.children
                        missing.update(child for child in children if child not in self.cache)
                        if all(child in self.cache for child in children):
                            for child in children:
                                visit(child)
                            return
                    if tile in self.cache:
                        visible.append(tile)
                    else:
                        missing.add(tile)

                for root in roots:
                    visit(root)
                while len(self.cache) > TILE_CACHE_SIZE:
                    evict = next(tile for tile in self.cache if tile not in required)
                    del self.cache[evict]
                layout = {
                    "type": "terrain_tile_layout", "observerGeneration": request.observer_generation,
                    "keys": [tile.key for tile in visible if self.cache[tile][0]["indexCount"]],
                    "residentKeys": [tile.key for tile in self.cache],
                    "eastM": east, "northM": north, "radiusM": radius,
                }
                if layout != self.layout:
                    self.layout = layout
                    await self.send(layout)
                coverage = None if missing else self._coverage(visible, east, north, radius)
                phase = "loading" if coverage is None else "ready" if coverage >= .99 else "partial" if coverage else "unavailable"
                status = {
                    "type": "terrain_stream_status", "generation": generation, "phase": phase,
                    "requestedRadiusM": radius, "coverage": coverage,
                    "progress": len(required.intersection(self.cache)) / len(required),
                }
                if status != self.status:
                    self.status = status
                    await self.send(status)
                if not missing:
                    if view == self.view:
                        return
                    continue
                batch = sorted(missing, key=lambda tile: (tile.distance(east, north), -tile.level, tile))[:8]
                buffers = await asyncio.to_thread(self._build, request, batch, cancel)
                if cancel.is_set():
                    return
                for tile, (metadata, payload, mask) in zip(batch, buffers, strict=True):
                    if cancel.is_set():
                        return
                    metadata.update({
                        "role": "terrain_tile", "contentKey": tile.key,
                        "observerGeneration": request.observer_generation, "version": generation,
                    })
                    self.cache[tile] = metadata, payload, mask
                    if metadata["indexCount"] and not cancel.is_set():
                        await self.publish(f"earth.terrain.tile/{tile.key}", str(generation), metadata, payload)
        except DemSamplingCancelled:
            return
        except Exception:
            log.exception("No s'han pogut preparar les tessel·les DEM")
            if not cancel.is_set() and self.view is not None:
                self.status = {
                    "type": "terrain_stream_status", "generation": generation, "phase": "error",
                    "requestedRadiusM": self.view[3], "progress": None, "coverage": None,
                }
                await self.send(self.status)

    def _coverage(self, visible: list[Tile], east: float, north: float, radius: float) -> float:
        total = 0.0
        for tile in visible:
            step = tile.span / tile.segments
            offsets = (np.arange(tile.segments) + .5) * step
            dx = (offsets + tile.x * tile.span - east)[None, :]
            dy = (offsets + tile.y * tile.span - north)[:, None]
            total += np.count_nonzero(self.cache[tile][2] & (dx * dx + dy * dy < radius * radius)) * step * step
        return min(1.0, total / (math.pi * radius * radius))

    async def replay(self) -> None:
        for metadata, payload, _ in tuple(self.cache.values()):
            if metadata["indexCount"]:
                await self.publish(f"earth.terrain.tile/{metadata['tileKey']}", str(metadata["version"]), metadata, payload)
        if self.layout is not None:
            await self.send(self.layout)
        if self.status is not None:
            await self.send(self.status)
