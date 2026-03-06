from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, UniqueConstraint
from sqlalchemy.types import JSON
from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def uuid_str() -> str:
    return uuid.uuid4().hex


class Project(SQLModel, table=True):
    __tablename__ = "projects"

    id: str = Field(default_factory=uuid_str, primary_key=True)
    name: str = Field(index=True)
    description: str
    created_at: datetime = Field(default_factory=utcnow, index=True)
    updated_at: datetime = Field(default_factory=utcnow, index=True)


class Agent(SQLModel, table=True):
    __tablename__ = "agents"
    __table_args__ = (
        UniqueConstraint("project_id", "name", name="uq_agents_project_id_name"),
    )

    id: str = Field(default_factory=uuid_str, primary_key=True)
    project_id: str = Field(foreign_key="projects.id", index=True)
    name: str = Field(index=True)
    display_name: str | None = None
    role: str
    instruction: str | None = None
    avatar_id: int = Field(index=True)
    meta_json: dict | None = Field(default=None, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=utcnow, index=True)
    updated_at: datetime = Field(default_factory=utcnow, index=True)


class Message(SQLModel, table=True):
    __tablename__ = "messages"

    id: int | None = Field(default=None, primary_key=True)
    project_id: str = Field(foreign_key="projects.id", index=True)
    channel: str = Field(default="default", index=True)
    sender_principal: str = Field(index=True)

    content_json: object = Field(sa_column=Column(JSON))
    visibility_mode: str = Field(default="public", index=True)
    visibility_principals: list[str] = Field(default_factory=list, sa_column=Column(JSON))

    created_at: datetime = Field(default_factory=utcnow, index=True)

