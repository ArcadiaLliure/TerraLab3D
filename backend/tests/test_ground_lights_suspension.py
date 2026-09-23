"""Proves de regressió per a la suspensió del Pas 7.3."""

import pytest
from terralab3d.application.ground_lights_coordinator import GroundLightsCoordinator

def test_ground_lights_coordinator_is_suspended_by_default():
    """Acredita que les llums terrestres estan desactivades inicialment."""
    calls = []
    async def mock_publisher(payload: dict) -> None:
        calls.append(payload)

    # El coordinador s'instancia però ha d'estar inactiu per defecte
    coordinator = GroundLightsCoordinator(None, mock_publisher)
    assert not coordinator.enabled, "El coordinador ha d'estar desactivat per defecte per la suspensió del Pas 7.3"
    assert not coordinator.diagnostic_only

@pytest.mark.anyio
async def test_suspended_coordinator_ignores_publish_requests():
    """Acredita que una petició ordinària no genera descriptors visuals mentre la funcionalitat està suspesa."""
    calls = []
    async def mock_publisher(payload: dict) -> None:
        calls.append(payload)

    coordinator = GroundLightsCoordinator(None, mock_publisher)
    
    # Simula una petició de navegació ordinària (no diagnòstica, no explícita)
    await coordinator.publish_for_location(41.38, 2.17, 25000.0, 1)
    
    # Atès que està suspès, no s'ha d'haver generat cap crida de publicació
    assert len(calls) == 0, "No s'ha de publicar res si el coordinador està desactivat"

@pytest.mark.anyio
async def test_diagnostic_mode_allows_publication():
    """Acredita que només el mode diagnòstic pot reactivar la capa (provant la lògica interna del coordinador)."""
    calls = []
    async def mock_publisher(payload: dict) -> None:
        calls.append(payload)
        
    class MockField:
        source_sha256 = "mock_sha"
        def radius(self, latitude_deg, longitude_deg, radius_m, factor, max_cells):
            return []
            
    coordinator = GroundLightsCoordinator(MockField(), mock_publisher)
    coordinator.enabled = True
    
    # Forcem publish
    await coordinator.publish_for_location(41.38, 2.17, 25000.0, 1)
    
    # Comprovem que task va processar alguna cosa
    assert coordinator._drain_task is not None
    await coordinator._drain_task
    
    assert len(calls) > 0, "Amb enabled=True, s'ha de publicar un snapshot diagnòstic"
