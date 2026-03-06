from __future__ import annotations

from pathlib import Path

import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from starlette.staticfiles import StaticFiles
from contextlib import asynccontextmanager

from mcp.server.fastmcp.server import StreamableHTTPASGIApp

from . import __version__
from .api import router as api_router
from .db import init_db
from .mcp_app import build_mcp
from .settings import Settings


def _dist_dir() -> Path:
    # ai-chats/aichats -> ai-chats/ui/dist
    return Path(__file__).resolve().parents[1] / "ui" / "dist"


def create_app() -> FastAPI:
    settings = Settings()

    # MCP (HTTP transport) mounted under the same port.
    mcp = build_mcp(streamable_http_path="/mcp")
    _ = mcp.streamable_http_app()  # initialize session manager lazily
    mcp_asgi = StreamableHTTPASGIApp(mcp.session_manager)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        init_db()
        async with mcp.session_manager.run():
            yield

    app = FastAPI(title="ai-chats", version=__version__, lifespan=lifespan)
    app.include_router(api_router)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_allow_origins or ["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # MCP endpoint (Streamable HTTP)
    app.add_route("/mcp", mcp_asgi)
    app.add_route("/mcp/", mcp_asgi)

    dist_dir = _dist_dir()
    if dist_dir.is_dir():
        index_file = dist_dir / "index.html"

        # Serve the built React UI (static) from the same origin/port.
        # Keep this mount last so /api and /mcp routes win.
        app.mount("/", StaticFiles(directory=dist_dir, html=True), name="ui")

        @app.middleware("http")
        async def _spa_fallback_middleware(request: Request, call_next):
            response = await call_next(request)
            if response.status_code != 404:
                return response

            path = request.url.path
            if path.startswith("/api") or path.startswith("/mcp"):
                return response

            accept = request.headers.get("accept", "")
            if request.method == "GET" and "text/html" in accept and index_file.is_file():
                return FileResponse(index_file)

            return response
    else:

        @app.get("/", include_in_schema=False)
        def _ui_not_built():
            return PlainTextResponse(
                "UI not built. Run `make ui-build` (or `make run`) in ai-chats/.",
                status_code=503,
            )

    return app


app = create_app()


def main() -> None:
    uvicorn.run("aichats.oneproc:app", host="127.0.0.1", port=8000, reload=False)
