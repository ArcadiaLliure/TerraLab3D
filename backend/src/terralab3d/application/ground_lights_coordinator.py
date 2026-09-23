"""Coordinador d'aplicació per a la visualització de llums nocturns terrestres.

Connecta el port de camp emissiu B amb la capa visual Three.js a través del pont.
"""

from __future__ import annotations

import logging
from typing import Any, Callable, Awaitable

from terralab3d.application.ports.ground_emission import GroundEmissionFieldPort
from terralab3d.domain.light_pollution.procedural_lights import (
    GroundLightCellDescriptor,
    ProceduralLightOptions,
    generate_procedural_lights,
)

log = logging.getLogger("terralab3d.ground_lights")


class GroundLightsCoordinator:
    """Gestiona les consultes del camp emissiu B i la seva transformació a descriptors visuals."""

    def __init__(
        self,
        emission_field: GroundEmissionFieldPort,
        publish_func: Callable[[dict[str, Any]], Awaitable[None]] | None = None,
    ) -> None:
        self._field = emission_field
        self._publish = publish_func
        # Suspès (decisió funcional 2026-09-22): la representació ordinària de llums
        # terrestres procedimentals queda desactivada fins a disposar de vectorització
        # geogràfica. El camp B continua disponible per al solver C (skyglow).
        self._enabled = False
        self._diagnostic_only = False
        self._procedural_version = "v1"
        self._generation = 0
        self._pending_request: tuple[float, float, float, int] | None = None
        self._drain_task: Any = None

    @property
    def enabled(self) -> bool:
        return self._enabled

    @enabled.setter
    def enabled(self, value: bool) -> None:
        self._enabled = bool(value)

    @property
    def diagnostic_only(self) -> bool:
        return self._diagnostic_only

    @diagnostic_only.setter
    def diagnostic_only(self, value: bool) -> None:
        self._diagnostic_only = bool(value)

    def set_publisher(self, publish_func: Callable[[dict[str, Any]], Awaitable[None]]) -> None:
        self._publish = publish_func

    def query_region(
        self,
        latitude_deg: float,
        longitude_deg: float,
        radius_m: float = 18_000.0,
        factor: int = 1,
        max_cells: int = 35_000,
        options: ProceduralLightOptions | None = None,
    ) -> tuple[GroundLightCellDescriptor, ...]:
        """Consulta una regió al voltant d'un punt i genera els descriptors visuals."""
        opts = options or ProceduralLightOptions(procedural_version=self._procedural_version)
        available_factors = (1, 32, 128, 512)
        factors_to_try = [f for f in available_factors if f >= factor]
        if not factors_to_try:
            factors_to_try = [available_factors[-1]]

        cells = None
        for current_factor in factors_to_try:
            try:
                cells = self._field.radius(
                    latitude_deg=latitude_deg,
                    longitude_deg=longitude_deg,
                    radius_m=radius_m,
                    factor=current_factor,
                    max_cells=max_cells,
                )
                break
            except ValueError as exc:
                log.warning(
                    "Consulta emissiva amb factor=%d ha fallat: %s. Provant següent factor disponible.",
                    current_factor,
                    exc,
                )

        if cells is None:
            log.error("No s'han pogut obtenir cel·les emissives després de provar factors.")
            return ()

        descriptors = [generate_procedural_lights(cell, opts) for cell in cells]
        return tuple(descriptors)

    def build_snapshot_payload(
        self,
        descriptors: tuple[GroundLightCellDescriptor, ...],
        center_lat: float,
        center_lon: float,
        max_total_points: int = 10_000,
    ) -> dict[str, Any]:
        """Construeix el payload de missatge per al frontend amb mida continguda."""
        cells_dto = []
        all_points_with_cell = []
        total_proxy = 0.0

        for desc in descriptors:
            total_proxy += desc.total_proxy
            if not desc.points and desc.residual_weight <= 0.01:
                continue
            for p in desc.points:
                all_points_with_cell.append((desc, p))

        # Si supera el límit raonable de punts, prioritzar els punts amb més pes emissiu
        if len(all_points_with_cell) > max_total_points:
            all_points_with_cell.sort(key=lambda item: item[1].weight, reverse=True)
            chosen_items = all_points_with_cell[:max_total_points]
        else:
            chosen_items = all_points_with_cell

        # Agrupar punts seleccionats per cel·la
        cell_points_map: dict[str, list[dict[str, Any]]] = {}
        for desc, p in chosen_items:
            pts = cell_points_map.setdefault(desc.cell_id, [])
            pts.append({
                "pointId": p.point_id,
                "lat": p.latitude_deg,
                "lon": p.longitude_deg,
                "elevation": p.elevation_m,
                "weight": p.weight,
                "size": p.size_m,
            })

        total_points = len(chosen_items)

        # Construir DTO només de cel·les rellevants
        for desc in descriptors:
            pts = cell_points_map.get(desc.cell_id, [])
            has_residual = desc.residual_weight > 0.01
            if not pts and not has_residual:
                continue

            cells_dto.append({
                "cellId": desc.cell_id,
                "factor": desc.factor,
                "footprint": desc.footprint_wgs84,
                "points": pts,
                "residualWeight": desc.residual_weight if has_residual else 0.0,
                "totalProxy": desc.total_proxy,
                "terrainStatus": desc.terrain_status,
                "elevation": desc.elevation_m,
            })

        return {
            "type": "ground_lights_snapshot",
            "sourceSha256": self._field.source_sha256,
            "version": self._procedural_version,
            "centerLat": center_lat,
            "centerLon": center_lon,
            "enabled": self._enabled,
            "diagnosticOnly": self._diagnostic_only,
            "totalPoints": total_points,
            "totalProxy": total_proxy,
            "cells": cells_dto,
        }

    async def publish_for_location(
        self,
        latitude_deg: float,
        longitude_deg: float,
        radius_m: float = 20_000.0,
        factor: int = 1,
    ) -> None:
        """Envia la petició de càrrega de llums nocturns (latest-wins no bloquejant)."""
        if not self._publish:
            return
        if not self._enabled:
            return
        self._pending_request = (latitude_deg, longitude_deg, radius_m, factor)
        import asyncio
        if self._drain_task is None or self._drain_task.done():
            self._drain_task = asyncio.create_task(self._drain())

    async def _drain(self) -> None:
        """Processa les peticions en cua assegurant que l'última sempre es publica."""
        import asyncio
        while self._pending_request is not None:
            req = self._pending_request
            self._pending_request = None
            lat, lon, radius_m, factor = req

            self._generation += 1
            gen = self._generation

            descriptors = await asyncio.to_thread(
                self.query_region, lat, lon, radius_m, factor
            )

            if self._pending_request is not None:
                continue

            payload = await asyncio.to_thread(
                self.build_snapshot_payload, descriptors, lat, lon
            )

            if self._pending_request is not None:
                continue

            if self._publish:
                try:
                    await self._publish(payload)
                    log.info(
                        "Snapshot de llums nocturns publicat: %d punts, %d cel·les (lat=%.4f, lon=%.4f)",
                        payload.get("totalPoints", 0),
                        len(payload.get("cells", [])),
                        lat,
                        lon,
                    )
                except Exception as exc:
                    log.warning("Error en publicar snapshot de llums nocturns: %s", exc)

