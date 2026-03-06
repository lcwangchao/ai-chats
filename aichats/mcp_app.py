from __future__ import annotations

from typing import Any

from mcp.server.fastmcp import FastMCP
from sqlmodel import Session

from .db import engine, init_db
from .schemas import AgentCreateIn, MessageSendIn, ProjectCloneOverrideIn, ProjectCreateIn, Visibility
from .service import (
    ServiceError,
    clone_project,
    create_project,
    delete_project,
    get_agent_prompt,
    get_project_prompts,
    list_agents,
    list_messages,
    list_projects,
    send_message,
)


def build_mcp(*, streamable_http_path: str = "/") -> FastMCP[None]:
    """
    Build an MCP server with ai-chats tools registered.

    - `streamable_http_path` controls the route path inside the Starlette app returned by
      `FastMCP.streamable_http_app()`. In `aichats.oneproc`, we call it to initialize
      the StreamableHTTP session manager, and register the ASGI handler at `/mcp`.
    """
    mcp = FastMCP(
        name="ai-chats",
        instructions="Multi-project chat system with visibility filtering. Pass principal explicitly for every tool call.",
        streamable_http_path=streamable_http_path,
    )

    @mcp.tool(name="help", description="Return brief usage help for this server.")
    def tool_help(principal: str) -> dict[str, Any]:
        _ = principal  # kept for consistency; help does not enforce principal permissions.
        return {
            "constraints": {
                "channel": "single default channel per project",
                "identity": "every call requires principal",
                "visibility": ["public", "allowlist", "denylist"],
            },
            "recommended_flow": [
                "projects.create -> prompts.get_project -> messages.send/messages.list",
                "or use UI to create project then copy prompts",
            ],
            "examples": {
                "messages.send": {
                    "principal": "agent/<agent_id>",
                    "project_id": "<project_id>",
                    "content": {"type": "text", "text": "hello"},
                    "visibility": {"mode": "public", "principals": []},
                }
            },
        }

    @mcp.tool(name="projects.create", description="Create a project (admin only).")
    def tool_projects_create(
        principal: str,
        name: str,
        description: str,
        agents: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        try:
            init_db()
            with Session(engine) as session:
                agents_in: list[AgentCreateIn] = []
                for a in agents or []:
                    # Backward compatible: old clients used {name, role, instruction}
                    if "display_name" not in a and "name" in a:
                        a = {**a, "display_name": a.get("name")}
                    agents_in.append(AgentCreateIn.model_validate(a))
                payload = ProjectCreateIn(
                    name=name,
                    description=description,
                    agents=agents_in,
                )
                project = create_project(session, principal, payload)
                agent_rows = list_agents(session, principal, project.id)
                return {
                    "project_id": project.id,
                    "default_channel": "default",
                    "agents": [
                        {
                            "agent_id": a.id,
                            "principal": f"agent/{a.id}",
                            "display_name": a.display_name,
                            "role": a.role,
                        }
                        for a in agent_rows
                    ],
                }
        except ServiceError as err:
            raise RuntimeError(err.message) from err

    @mcp.tool(name="projects.clone", description="Clone a project config (admin only). Does not clone messages.")
    def tool_projects_clone(
        principal: str,
        project_id: str,
        override: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        try:
            init_db()
            with Session(engine) as session:
                override_in = ProjectCloneOverrideIn.model_validate(override) if override is not None else None
                project = clone_project(session, principal, project_id, override_in)
                agent_rows = list_agents(session, principal, project.id)
                return {
                    "project_id": project.id,
                    "default_channel": "default",
                    "agents": [
                        {
                            "agent_id": a.id,
                            "principal": f"agent/{a.id}",
                            "display_name": a.display_name,
                            "role": a.role,
                        }
                        for a in agent_rows
                    ],
                }
        except ServiceError as err:
            raise RuntimeError(err.message) from err

    @mcp.tool(name="projects.list", description="List projects (admin only).")
    def tool_projects_list(principal: str) -> dict[str, Any]:
        try:
            init_db()
            with Session(engine) as session:
                projects = list_projects(session, principal)
                return {"projects": [p.model_dump() for p in projects]}
        except ServiceError as err:
            raise RuntimeError(err.message) from err

    @mcp.tool(name="projects.delete", description="Delete a project (admin only). Also deletes agents and messages.")
    def tool_projects_delete(principal: str, project_id: str) -> dict[str, Any]:
        try:
            init_db()
            with Session(engine) as session:
                delete_project(session, principal, project_id)
                return {"ok": True}
        except ServiceError as err:
            raise RuntimeError(err.message) from err

    @mcp.tool(name="agents.list", description="List agents in a project (admin only).")
    def tool_agents_list(principal: str, project_id: str) -> dict[str, Any]:
        try:
            init_db()
            with Session(engine) as session:
                agents = list_agents(session, principal, project_id)
                return {
                    "agents": [
                        {
                            "agent_id": a.id,
                            "principal": f"agent/{a.id}",
                            "display_name": a.display_name,
                            "role": a.role,
                            "instruction": a.instruction,
                            "avatar_id": a.avatar_id,
                        }
                        for a in agents
                    ]
                }
        except ServiceError as err:
            raise RuntimeError(err.message) from err

    @mcp.tool(name="prompts.get_project", description="Get all agent prompts for a project (admin only).")
    def tool_prompts_get_project(principal: str, project_id: str) -> dict[str, Any]:
        try:
            init_db()
            with Session(engine) as session:
                prompts = get_project_prompts(session, principal, project_id)
                return {"prompts": [p.model_dump() for p in prompts]}
        except ServiceError as err:
            raise RuntimeError(err.message) from err

    @mcp.tool(name="prompts.get_agent", description="Get a single agent prompt.")
    def tool_prompts_get_agent(principal: str, project_id: str, agent_id: str) -> dict[str, Any]:
        try:
            init_db()
            with Session(engine) as session:
                prompt_text = get_agent_prompt(session, principal, project_id, agent_id)
                return {"prompt_text": prompt_text}
        except ServiceError as err:
            raise RuntimeError(err.message) from err

    @mcp.tool(name="messages.send", description="Send a message as principal into default channel.")
    def tool_messages_send(
        principal: str,
        project_id: str,
        content: Any,
        visibility: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        try:
            init_db()
            with Session(engine) as session:
                payload = MessageSendIn(
                    content=content,
                    visibility=Visibility.model_validate(visibility) if visibility else Visibility(),
                )
                out = send_message(session, principal, project_id, payload)
                return out.model_dump()
        except ServiceError as err:
            raise RuntimeError(err.message) from err

    @mcp.tool(
        name="messages.list",
        description="List messages visible to principal. Admin can pass view_all=true to ignore visibility.",
    )
    def tool_messages_list(
        principal: str,
        project_id: str,
        after: int | None = None,
        before: int | None = None,
        limit: int | None = None,
        view_all: bool | None = None,
    ) -> dict[str, Any]:
        try:
            init_db()
            with Session(engine) as session:
                out = list_messages(
                    session,
                    principal,
                    project_id,
                    after=after,
                    before=before,
                    limit=int(limit or 50),
                    view_all=bool(view_all or False),
                )
                return out.model_dump()
        except ServiceError as err:
            raise RuntimeError(err.message) from err

    return mcp
