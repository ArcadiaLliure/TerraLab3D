from __future__ import annotations

import asyncio
from pathlib import Path

from aiohttp import ClientSession

from terralab3d.infrastructure.server import TerraLabServer
from terralab3d.infrastructure.websocket_bridge import WebSocketBridge


def test_live_frontend_files_are_never_reused_from_an_old_app_session(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<script src='/bundle.js'></script>", encoding="utf-8")
    (tmp_path / "bundle.js").write_text("console.log('current')", encoding="utf-8")
    (tmp_path / "bundle.css").write_text("body{}", encoding="utf-8")

    async def scenario() -> None:
        server = TerraLabServer(tmp_path, WebSocketBridge(), host="127.0.0.1", port=0)
        await server.start()
        try:
            async with ClientSession() as client:
                for path in ("/", "/bundle.js", "/bundle.css"):
                    async with client.get(f"{server.url}{path}") as response:
                        assert response.status == 200
                        assert response.headers["Cache-Control"] == "no-store"
        finally:
            await server.stop()

    asyncio.run(scenario())


def test_parallel_app_sessions_serve_their_own_frontend(tmp_path: Path) -> None:
    async def scenario() -> None:
        servers = []
        try:
            for label in ("anterior", "actual"):
                directory = tmp_path / label
                directory.mkdir()
                (directory / "bundle.js").write_text(label, encoding="utf-8")
                port = servers[0].actual_port if servers else 0
                server = TerraLabServer(directory, WebSocketBridge(), host="127.0.0.1", port=port)
                await server.start()
                servers.append(server)

            previous, current = servers
            assert current.actual_port != previous.actual_port
            async with ClientSession() as client:
                for server, label in zip(servers, ("anterior", "actual"), strict=True):
                    async with client.get(f"{server.url}/bundle.js") as response:
                        assert response.status == 200
                        assert await response.text() == label
        finally:
            for server in servers:
                await server.stop()

    asyncio.run(scenario())
