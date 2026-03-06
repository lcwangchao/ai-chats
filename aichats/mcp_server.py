from __future__ import annotations

import anyio

from .mcp_app import build_mcp


async def _run() -> None:
    mcp = build_mcp()
    await mcp.run_stdio_async()


def main() -> None:
    anyio.run(_run)


if __name__ == "__main__":
    main()

