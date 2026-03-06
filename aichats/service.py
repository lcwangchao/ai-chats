from __future__ import annotations

import secrets
from dataclasses import dataclass

from sqlmodel import Session, select

from .models import Agent, Message, Project, utcnow, uuid_str
from .prompts import render_agent_prompt, render_agent_prompt_ref
from .schemas import (
    AgentCreateIn,
    AgentUpdateIn,
    MessageListOut,
    MessageOut,
    MessageSendIn,
    MessageSendOut,
    ProjectCreateIn,
    ProjectCloneOverrideIn,
    PromptOut,
    TemplateOut,
    Visibility,
)
from .settings import Settings
from .templates import list_templates as _list_templates
from .visibility import is_visible


@dataclass(frozen=True)
class ServiceError(Exception):
    message: str
    status_code: int = 400

    def __str__(self) -> str:  # pragma: no cover
        return self.message


def _require_non_empty(value: str, *, field: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ServiceError(f"{field} is required")
    return cleaned


DEFAULT_AGENT_ROLE = "member"


def _agent_principal(agent_id: str) -> str:
    return f"agent/{agent_id}"


def parse_principal(principal: str) -> tuple[str, str | None]:
    cleaned = _require_non_empty(principal, field="principal")
    if cleaned == Settings().admin_principal:
        return ("admin", None)
    if cleaned.startswith("agent/") and len(cleaned) > len("agent/"):
        return ("agent", cleaned.removeprefix("agent/"))
    raise ServiceError("principal must be 'admin' or 'agent/<agent_id>'")


def require_admin(principal: str) -> None:
    kind, _ = parse_principal(principal)
    if kind != "admin":
        raise ServiceError("admin principal required", status_code=403)


def _get_project(session: Session, project_id: str) -> Project:
    project = session.get(Project, project_id)
    if project is None:
        raise ServiceError("project not found", status_code=404)
    return project


def _list_agents(session: Session, project_id: str) -> list[Agent]:
    return list(session.exec(select(Agent).where(Agent.project_id == project_id).order_by(Agent.created_at)).all())


def _agent_by_legacy_name(session: Session, project_id: str, legacy_name: str) -> Agent | None:
    statement = select(Agent).where(Agent.project_id == project_id, Agent.name == legacy_name)
    return session.exec(statement).first()


def _resolve_agent_in_project(session: Session, project_id: str, agent_token: str) -> Agent | None:
    # Primary: principal uses agent.id
    by_id = session.get(Agent, agent_token)
    if by_id is not None and by_id.project_id == project_id:
        return by_id
    # Backward-compatible: accept agent/<agent.name> for existing data.
    return _agent_by_legacy_name(session, project_id, agent_token)


def normalize_principal_in_project(session: Session, project_id: str, principal: str) -> str:
    kind, agent_token = parse_principal(principal)
    if kind == "admin":
        return Settings().admin_principal
    if agent_token is None:
        raise ServiceError("invalid agent principal")
    agent = _resolve_agent_in_project(session, project_id, agent_token)
    if agent is None:
        raise ServiceError("unknown agent principal for this project", status_code=403)
    return _agent_principal(agent.id)


def _principal_alias_map(session: Session, project_id: str) -> dict[str, str]:
    mapping: dict[str, str] = {Settings().admin_principal: Settings().admin_principal}
    for agent in _list_agents(session, project_id):
        canonical = _agent_principal(agent.id)
        mapping[canonical] = canonical
        mapping[_agent_principal(agent.name)] = canonical
    return mapping


def ensure_principal_in_project(session: Session, project_id: str, principal: str) -> str:
    return normalize_principal_in_project(session, project_id, principal)


def normalize_visibility_in_project(session: Session, project_id: str, visibility: Visibility) -> Visibility:
    if visibility.mode == "public":
        return Visibility(mode="public", principals=[])

    raw = [p.strip() for p in visibility.principals if p.strip()]
    if not raw:
        raise ServiceError("visibility.principals must be non-empty for allowlist/denylist")

    normalized: list[str] = []
    seen: set[str] = set()
    for p in raw:
        canonical = normalize_principal_in_project(session, project_id, p)
        if canonical in seen:
            continue
        seen.add(canonical)
        normalized.append(canonical)

    return Visibility(mode=visibility.mode, principals=normalized)


def create_project(session: Session, principal: str, payload: ProjectCreateIn) -> Project:
    require_admin(principal)

    project_name = _require_non_empty(payload.name, field="project.name")
    description = payload.description.strip()

    agents_in: list[AgentCreateIn] = []
    for agent_in in payload.agents:
        display_name = _require_non_empty(agent_in.display_name, field="agent.display_name")
        role = (agent_in.role or "").strip() or DEFAULT_AGENT_ROLE
        instruction = agent_in.instruction.strip() if agent_in.instruction and agent_in.instruction.strip() else None
        agents_in.append(agent_in.model_copy(update={"display_name": display_name, "role": role, "instruction": instruction}))

    now = utcnow()
    project = Project(name=project_name, description=description, created_at=now, updated_at=now)
    session.add(project)
    session.flush()

    for agent_in in agents_in:
        avatar_id = secrets.randbelow(256)
        agent_id = uuid_str()
        agent = Agent(
            id=agent_id,
            project_id=project.id,
            # Keep Agent.name as a legacy identifier; new principal uses Agent.id.
            name=agent_id,
            display_name=agent_in.display_name,
            role=agent_in.role or DEFAULT_AGENT_ROLE,
            instruction=agent_in.instruction,
            avatar_id=avatar_id,
            created_at=now,
            updated_at=now,
        )
        session.add(agent)

    session.commit()
    session.refresh(project)
    return project


def list_projects(session: Session, principal: str) -> list[Project]:
    require_admin(principal)
    return list(session.exec(select(Project).order_by(Project.created_at.desc())).all())


def get_project(session: Session, principal: str, project_id: str) -> Project:
    require_admin(principal)
    return _get_project(session, project_id)


def clone_project(
    session: Session,
    principal: str,
    project_id: str,
    override: ProjectCloneOverrideIn | None,
) -> Project:
    require_admin(principal)

    source = _get_project(session, project_id)
    agents = _list_agents(session, project_id)

    new_name_default = f"{source.name}-copy"
    new_name = _require_non_empty((override.name if override and override.name else new_name_default), field="override.name")
    new_description = (override.description if override and override.description is not None else source.description).strip()

    now = utcnow()
    cloned = Project(name=new_name, description=new_description, created_at=now, updated_at=now)
    session.add(cloned)
    session.flush()

    for a in agents:
        new_agent_id = uuid_str()
        session.add(
            Agent(
                id=new_agent_id,
                project_id=cloned.id,
                name=new_agent_id,
                display_name=a.display_name,
                role=a.role,
                instruction=a.instruction,
                avatar_id=a.avatar_id,
                meta_json=a.meta_json,
                created_at=now,
                updated_at=now,
            )
        )

    session.commit()
    session.refresh(cloned)
    return cloned


def delete_project(session: Session, principal: str, project_id: str) -> None:
    require_admin(principal)
    project = _get_project(session, project_id)

    # Delete dependent rows explicitly (SQLite + SQLModel create_all does not auto-manage cascades).
    for row in session.exec(select(Message).where(Message.project_id == project_id)).all():
        session.delete(row)
    for row in session.exec(select(Agent).where(Agent.project_id == project_id)).all():
        session.delete(row)

    session.delete(project)
    session.commit()


def create_agent(session: Session, principal: str, project_id: str, payload: AgentCreateIn) -> Agent:
    require_admin(principal)
    project = _get_project(session, project_id)

    display_name = _require_non_empty(payload.display_name, field="agent.display_name")
    role = (payload.role or "").strip() or DEFAULT_AGENT_ROLE
    instruction = payload.instruction.strip() if payload.instruction and payload.instruction.strip() else None
    agent_id = uuid_str()

    now = utcnow()
    agent = Agent(
        id=agent_id,
        project_id=project.id,
        name=agent_id,
        display_name=display_name,
        role=role,
        instruction=instruction,
        avatar_id=secrets.randbelow(256),
        created_at=now,
        updated_at=now,
    )
    session.add(agent)
    project.updated_at = now
    session.add(project)
    session.commit()
    session.refresh(agent)
    return agent


def update_agent(session: Session, principal: str, project_id: str, agent_id: str, payload: AgentUpdateIn) -> Agent:
    require_admin(principal)
    project = _get_project(session, project_id)

    agent = session.get(Agent, agent_id)
    if agent is None or agent.project_id != project_id:
        raise ServiceError("agent not found", status_code=404)

    updated = False
    if payload.display_name is not None:
        agent.display_name = _require_non_empty(payload.display_name, field="agent.display_name")
        updated = True
    if payload.role is not None:
        agent.role = payload.role.strip() or DEFAULT_AGENT_ROLE
        updated = True
    if payload.instruction is not None:
        cleaned = payload.instruction.strip()
        agent.instruction = cleaned if cleaned else None
        updated = True

    if updated:
        now = utcnow()
        agent.updated_at = now
        project.updated_at = now
        session.add(agent)
        session.add(project)
        session.commit()
        session.refresh(agent)

    return agent


def delete_agent(session: Session, principal: str, project_id: str, agent_id: str) -> None:
    require_admin(principal)
    project = _get_project(session, project_id)

    agent = session.get(Agent, agent_id)
    if agent is None or agent.project_id != project_id:
        raise ServiceError("agent not found", status_code=404)

    now = utcnow()
    project.updated_at = now
    session.add(project)
    session.delete(agent)
    session.commit()


def list_agents(session: Session, principal: str, project_id: str) -> list[Agent]:
    require_admin(principal)
    _get_project(session, project_id)
    return _list_agents(session, project_id)


def list_templates(principal: str) -> list[TemplateOut]:
    require_admin(principal)
    return _list_templates()


def get_project_prompts(session: Session, principal: str, project_id: str, *, base_url: str | None = None) -> list[PromptOut]:
    require_admin(principal)
    project = _get_project(session, project_id)
    agents = _list_agents(session, project_id)

    resolved_base_url = (base_url or Settings().base_url).rstrip("/")
    prompts: list[PromptOut] = []
    for agent in agents:
        agent_principal = _agent_principal(agent.id)
        prompt_url = f"{resolved_base_url}/api/projects/{project.id}/agents/{agent.id}/prompt?principal={agent_principal}"
        prompts.append(
            PromptOut(
                agent_id=agent.id,
                principal=agent_principal,
                display_name=agent.display_name,
                role=agent.role,
                prompt_url=prompt_url,
                prompt_ref=render_agent_prompt_ref(project=project, agent=agent, prompt_url=prompt_url),
            )
        )
    return prompts


def get_agent_prompt(
    session: Session,
    principal: str,
    project_id: str,
    agent_id: str,
    *,
    base_url: str | None = None,
) -> str:
    _get_project(session, project_id)
    # Allow both admin and in-project agents to fetch prompts (handy for self-check).
    ensure_principal_in_project(session, project_id, principal)

    agent = session.get(Agent, agent_id)
    if agent is None or agent.project_id != project_id:
        raise ServiceError("agent not found", status_code=404)
    project = _get_project(session, project_id)
    return render_agent_prompt(project=project, agent=agent, base_url=base_url)


def send_message(
    session: Session,
    principal: str,
    project_id: str,
    payload: MessageSendIn,
) -> MessageSendOut:
    _get_project(session, project_id)
    principal = ensure_principal_in_project(session, project_id, principal)
    visibility = normalize_visibility_in_project(session, project_id, payload.visibility)

    now = utcnow()
    message = Message(
        project_id=project_id,
        channel=Settings().default_channel,
        sender_principal=principal,
        content_json=payload.content,
        visibility_mode=visibility.mode,
        visibility_principals=visibility.principals,
        created_at=now,
    )
    session.add(message)
    session.commit()
    session.refresh(message)
    return MessageSendOut(message_id=message.id or 0, created_at=message.created_at)


def list_messages(
    session: Session,
    principal: str,
    project_id: str,
    *,
    after: int | None = None,
    before: int | None = None,
    limit: int = 50,
    view_all: bool = False,
) -> MessageListOut:
    _get_project(session, project_id)
    principal = ensure_principal_in_project(session, project_id, principal)
    alias_map = _principal_alias_map(session, project_id)

    kind, _ = parse_principal(principal)
    can_view_all = view_all and kind == "admin"

    def base_stmt():
        stmt = select(Message).where(
            Message.project_id == project_id,
            Message.channel == Settings().default_channel,
        )
        if before is not None:
            stmt = stmt.where(Message.id < before)
        return stmt

    visible: list[MessageOut] = []
    scanned_cursor: int | None = after
    scanned_rows = 0
    max_scan = max(limit * 20, 500)

    while len(visible) < limit and scanned_rows < max_scan:
        stmt = base_stmt()
        if scanned_cursor is not None:
            stmt = stmt.where(Message.id > scanned_cursor)
        stmt = stmt.order_by(Message.id).limit(min(limit, 200))

        rows = list(session.exec(stmt).all())
        if not rows:
            break

        for row in rows:
            if row.id is not None:
                scanned_cursor = row.id
            scanned_rows += 1

            principals_norm: list[str] = []
            if row.visibility_mode != "public":
                seen: set[str] = set()
                for p in row.visibility_principals or []:
                    cleaned = p.strip()
                    if not cleaned:
                        continue
                    canonical = alias_map.get(cleaned, cleaned)
                    if canonical in seen:
                        continue
                    seen.add(canonical)
                    principals_norm.append(canonical)

            visibility = Visibility(mode=row.visibility_mode, principals=principals_norm)
            if not can_view_all and not is_visible(visibility, principal):
                continue

            sender_principal = alias_map.get(row.sender_principal, row.sender_principal)
            visible.append(
                MessageOut(
                    id=row.id or 0,
                    sender_principal=sender_principal,
                    content=row.content_json,
                    visibility=visibility,
                    created_at=row.created_at,
                )
            )
            if len(visible) >= limit:
                break

        if len(rows) < min(limit, 200):
            break

    return MessageListOut(messages=visible, next_cursor=scanned_cursor)
