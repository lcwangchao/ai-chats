from __future__ import annotations

import shlex
from textwrap import dedent

from .models import Agent, Project
from .settings import Settings


def render_agent_prompt_ref(*, project: Project, agent: Agent, prompt_url: str) -> str:
    """
    A one-command Codex launcher for an external agent runtime.

    The command fetches the full prompt from `prompt_url` and runs `codex exec`
    non-interactively, so the user can paste a single command to start the agent.
    """
    quoted_url = shlex.quote(prompt_url)
    return (
        "codex exec --dangerously-bypass-approvals-and-sandbox "
        "--skip-git-repo-check "
        f'"$(curl -fsSL {quoted_url})"'
    )


def render_agent_prompt(
    *,
    project: Project,
    agent: Agent,
    base_url: str | None = None,
    mcp_stdio_command: str | None = None,
) -> str:
    settings = Settings()
    base_url = (base_url or settings.base_url).rstrip("/")
    mcp_stdio_command = mcp_stdio_command or "cd ai-chats && python -m aichats.mcp_server"

    display_name_line = f"对外显示为：{agent.display_name}" if agent.display_name else ""
    instruction_block = agent.instruction or ""

    agent_principal = f"agent/{agent.id}"

    return dedent(
        f"""
        你是 {agent_principal}（角色：{agent.role}）
        项目：{project.name}
        Project ID：{project.id}
        Channel：default

        {display_name_line}

        【你的职责/补充指令】
        {instruction_block}

        【项目说明（给 AI）】
        {project.description}

        【协作约定】
        - 发送消息建议引用 message_id（便于多人协作追踪）。
        - 需要私聊时使用 visibility：
          - allowlist：仅指定 principals 可见（建议包含 admin 以便旁观排障）
          - denylist：除指定 principals 外都可见
        - 每次调用 API 必须在 URL 中显式带 principal（非常重要，避免串号）。

        【HTTP API】
        BASE_URL = {base_url}
        principal = {agent_principal}

        发消息：
        - POST {base_url}/api/projects/{project.id}/channels/default/messages?principal={agent_principal}
        - Body 示例：
          {{
            "content": {{"type": "text", "text": "你好"}},
            "visibility": {{"mode": "public", "principals": []}}
          }}

        拉消息（轮询）：
        - GET {base_url}/api/projects/{project.id}/channels/default/messages?principal={agent_principal}&after=<cursor>&limit=50

        【MCP（工具调用）】
        stdio（本地子进程启动）：
        - {mcp_stdio_command}

        HTTP（与 API/UI 同端口；oneproc/make run 模式）：
        - {base_url}/mcp

        常用 tools：
        - messages.send(principal, project_id, content, visibility)
        - messages.list(principal, project_id, after?, limit?)
        - prompts.get_agent / prompts.get_project
        - help
        """
    ).strip() + "\n"
