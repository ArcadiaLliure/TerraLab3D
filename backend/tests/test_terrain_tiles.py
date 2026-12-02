import numpy as np

from terralab3d.application.terrain_tiles import LEAF_BUDGET, Tile, _tile_mesh, plan_tiles


def leaf_tiles(*view: float) -> set[Tile]:
    roots, splits = plan_tiles(*view)
    return (set(roots) | {child for tile in splits for child in tile.children}) - splits


def test_lod_refines_near_aircraft_and_covers_the_requested_disk() -> None:
    east, north, altitude, radius = 5100.0, 800.0, 5400.0, 150000.0
    leaves = leaf_tiles(east, north, altitude, radius, 42)
    assert len(leaves) <= LEAF_BUDGET
    nearest = min(tile.span for tile in leaves if tile.distance(east, north) == 0)
    assert nearest <= 1280
    assert max(tile.span for tile in leaves) >= nearest * 16
    for angle in np.linspace(0, 2 * np.pi, 81):
        for radial in (1.0, 5000.0, 75000.0, radius - 10):
            x, y = east + radial * np.cos(angle), north + radial * np.sin(angle)
            matches = [tile for tile in leaves if tile.x * tile.span <= x < (tile.x + 1) * tile.span
                       and tile.y * tile.span <= y < (tile.y + 1) * tile.span]
            assert len(matches) == 1
    assert any(tile.level == 0 for tile in leaf_tiles(east, north, 2.0, radius, 60))


def test_tile_skirts_are_excluded_from_surface_and_holes_stay_empty() -> None:
    tile = Tile(0, -1, 1)
    size = tile.segments + 3
    east, north = np.meshgrid(np.arange(size) * 10, np.arange(size) * 10)
    points = np.stack((east, east * .25 + north * .1, -north), axis=-1).astype(np.float32)
    valid = np.ones((size, size), dtype=bool)
    valid[1, 1] = False
    points[1, 1] = 0
    metadata, payload, cells = _tile_mesh(tile, points, valid)
    assert not cells[0, 0] and cells.sum() == tile.segments ** 2 - 1
    assert metadata["indexCount"] > metadata["surfaceIndexCount"] == cells.sum() * 6
    positions = np.frombuffer(payload, dtype="<f4", count=metadata["vertexCount"] * 3).reshape(-1, 3)
    assert positions[:, 0].min() == -320 and positions[:, 2].max() == -320
