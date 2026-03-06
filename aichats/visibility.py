from __future__ import annotations

from .schemas import Visibility


def is_visible(visibility: Visibility, viewer_principal: str) -> bool:
    if visibility.mode == "public":
        return True
    if visibility.mode == "allowlist":
        return viewer_principal in visibility.principals
    if visibility.mode == "denylist":
        return viewer_principal not in visibility.principals
    return False

