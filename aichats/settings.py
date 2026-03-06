from __future__ import annotations

from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_data_dir() -> Path:
    return Path(__file__).resolve().parents[1] / ".data"


def _default_db_url() -> str:
    data_dir = _default_data_dir()
    # Use absolute path so cwd does not affect DB location.
    db_path = data_dir / "aichats.sqlite3"
    return f"sqlite:///{db_path.as_posix()}"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="AICHATS_",
        env_file=".env",
        extra="ignore",
    )

    admin_principal: str = "admin"
    default_channel: str = "default"

    db_url: str = Field(default_factory=_default_db_url)
    base_url: str = "http://localhost:8000"

    cors_allow_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ]
    )

