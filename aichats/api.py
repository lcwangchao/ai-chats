from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from fastapi.responses import PlainTextResponse
from sqlmodel import Session

from . import __version__
from .db import get_session
from .models import Agent
from .schemas import (
    AgentCreateIn,
    AgentUpdateIn,
    AgentOut,
    MessageListOut,
    MessageSendIn,
    MessageSendOut,
    ProjectCloneIn,
    ProjectCreateIn,
    ProjectDetailOut,
    ProjectPromptsOut,
    ProjectSummaryOut,
    TemplateOut,
)
from .service import (
    ServiceError,
    clone_project,
    create_agent,
    create_project,
    delete_agent,
    delete_project,
    get_agent_prompt,
    get_project_prompts,
    list_agents,
    list_messages,
    list_projects,
    list_templates,
    send_message,
    update_agent,
)
from .service import get_project as svc_get_project
from .settings import Settings

router = APIRouter(prefix="/api")


def get_principal(
    principal: str | None = Query(default=None),
    x_principal: str | None = Header(default=None, alias="X-Principal", include_in_schema=False),
) -> str:
    """
    Identity of the caller, passed via URL query parameter.

    We keep a fallback to X-Principal for backward compatibility, but the UI/docs
    should always use `?principal=...`.
    """
    if principal and principal.strip():
        return principal.strip()
    if x_principal and x_principal.strip():
        return x_principal.strip()
    raise HTTPException(status_code=400, detail="Missing principal. Provide ?principal=admin or ?principal=agent/<agent_id>.")


def _service_error_to_http(err: ServiceError) -> HTTPException:
    return HTTPException(status_code=err.status_code, detail=err.message)


def _agent_to_out(request: Request, agent: Agent) -> AgentOut:
    avatar_url = str(request.base_url).rstrip("/") + f"/api/avatars/{agent.avatar_id}.svg"
    principal = f"agent/{agent.id}"
    return AgentOut.model_validate({**agent.model_dump(), "avatar_url": avatar_url, "principal": principal})


@router.get("/healthz")
def healthz():
    return {"ok": True, "version": __version__}


@router.post("/projects", response_model=ProjectDetailOut)
def api_create_project(
    request: Request,
    payload: ProjectCreateIn,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        project = create_project(session, principal, payload)
    except ServiceError as err:
        raise _service_error_to_http(err)

    # Fill avatar_url with request base URL.
    agents = list_agents(session, principal, project.id)
    return ProjectDetailOut(
        **ProjectSummaryOut.model_validate(project).model_dump(),
        agents=[_agent_to_out(request, a) for a in agents],
        default_channel=Settings().default_channel,
    )


@router.get("/projects", response_model=list[ProjectSummaryOut])
def api_list_projects(
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        return list_projects(session, principal)
    except ServiceError as err:
        raise _service_error_to_http(err)


@router.get("/projects/{project_id}", response_model=ProjectDetailOut)
def api_get_project(
    request: Request,
    project_id: str,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        project = svc_get_project(session, principal, project_id)
        agents = list_agents(session, principal, project_id)
    except ServiceError as err:
        raise _service_error_to_http(err)

    return ProjectDetailOut(
        **ProjectSummaryOut.model_validate(project).model_dump(),
        agents=[_agent_to_out(request, a) for a in agents],
        default_channel=Settings().default_channel,
    )


@router.post("/projects/{project_id}/clone", response_model=ProjectDetailOut)
def api_clone_project(
    request: Request,
    project_id: str,
    payload: ProjectCloneIn | None = None,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        cloned = clone_project(session, principal, project_id, payload.override if payload else None)
    except ServiceError as err:
        raise _service_error_to_http(err)

    agents = list_agents(session, principal, cloned.id)
    return ProjectDetailOut(
        **ProjectSummaryOut.model_validate(cloned).model_dump(),
        agents=[_agent_to_out(request, a) for a in agents],
        default_channel=Settings().default_channel,
    )


@router.delete("/projects/{project_id}", status_code=204)
def api_delete_project(
    project_id: str,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        delete_project(session, principal, project_id)
    except ServiceError as err:
        raise _service_error_to_http(err)
    return Response(status_code=204)


@router.post("/projects/{project_id}/agents", response_model=AgentOut)
def api_create_agent(
    request: Request,
    project_id: str,
    payload: AgentCreateIn,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        agent = create_agent(session, principal, project_id, payload)
    except ServiceError as err:
        raise _service_error_to_http(err)
    return _agent_to_out(request, agent)


@router.patch("/projects/{project_id}/agents/{agent_id}", response_model=AgentOut)
def api_update_agent(
    request: Request,
    project_id: str,
    agent_id: str,
    payload: AgentUpdateIn,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        agent = update_agent(session, principal, project_id, agent_id, payload)
    except ServiceError as err:
        raise _service_error_to_http(err)
    return _agent_to_out(request, agent)


@router.delete("/projects/{project_id}/agents/{agent_id}", status_code=204)
def api_delete_agent(
    project_id: str,
    agent_id: str,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        delete_agent(session, principal, project_id, agent_id)
    except ServiceError as err:
        raise _service_error_to_http(err)
    return Response(status_code=204)


@router.get("/projects/{project_id}/agents", response_model=list[AgentOut])
def api_list_agents(
    request: Request,
    project_id: str,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        agents = list_agents(session, principal, project_id)
    except ServiceError as err:
        raise _service_error_to_http(err)
    return [_agent_to_out(request, a) for a in agents]


@router.get("/projects/{project_id}/prompts", response_model=ProjectPromptsOut)
def api_get_project_prompts(
    request: Request,
    project_id: str,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        prompts = get_project_prompts(session, principal, project_id, base_url=str(request.base_url).rstrip("/"))
        return ProjectPromptsOut(project_id=project_id, prompts=prompts)
    except ServiceError as err:
        raise _service_error_to_http(err)


@router.get("/templates", response_model=list[TemplateOut])
def api_list_templates(principal: str = Depends(get_principal)):
    try:
        return list_templates(principal)
    except ServiceError as err:
        raise _service_error_to_http(err)


@router.get("/projects/{project_id}/agents/{agent_id}/prompt", response_class=PlainTextResponse)
def api_get_agent_prompt(
    request: Request,
    project_id: str,
    agent_id: str,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        prompt_text = get_agent_prompt(session, principal, project_id, agent_id, base_url=str(request.base_url).rstrip("/"))
        return prompt_text
    except ServiceError as err:
        raise _service_error_to_http(err)


@router.post("/projects/{project_id}/channels/default/messages", response_model=MessageSendOut)
def api_send_message(
    project_id: str,
    payload: MessageSendIn,
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    try:
        return send_message(session, principal, project_id, payload)
    except ServiceError as err:
        raise _service_error_to_http(err)


@router.get("/projects/{project_id}/channels/default/messages", response_model=MessageListOut)
def api_list_messages(
    project_id: str,
    after: int | None = Query(default=None),
    before: int | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    view: str | None = Query(default=None),
    session: Session = Depends(get_session),
    principal: str = Depends(get_principal),
):
    view_all = view == "all"
    try:
        return list_messages(session, principal, project_id, after=after, before=before, limit=limit, view_all=view_all)
    except ServiceError as err:
        raise _service_error_to_http(err)


@router.get("/avatars/{avatar_id}.svg", name="get_avatar")
def get_avatar_svg(avatar_id: int):
    # Tiny built-in "cartoon-ish" SVG avatar set (0..255).
    if avatar_id < 0 or avatar_id > 255:
        raise HTTPException(status_code=404, detail="avatar not found")

    emojis = [
        "🐶",
        "🐱",
        "🐭",
        "🐹",
        "🐰",
        "🦊",
        "🐻",
        "🐼",
        "🐨",
        "🐯",
        "🦁",
        "🐮",
        "🐷",
        "🐸",
        "🐵",
        "🐔",
    ]
    palettes = ["#FFB703", "#FB8500", "#219EBC", "#8ECAE6", "#023047", "#9B5DE5", "#F15BB5", "#00BBF9"]

    emoji = emojis[avatar_id % len(emojis)]
    bg = palettes[(avatar_id // len(emojis)) % len(palettes)]

    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
  <rect width="96" height="96" rx="20" ry="20" fill="{bg}"/>
  <text x="48" y="58" font-size="44" text-anchor="middle" dominant-baseline="middle"> {emoji} </text>
</svg>"""
    return Response(content=svg, media_type="image/svg+xml")
