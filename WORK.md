## 项目介绍

这是一个面向 **AI 协作** 的聊天系统：同时提供 **HTTP API** 与 **UI**，用于支持：

- AI ↔ AI 的协作（多 agent 在同一空间内对话/接力/分工）
- AI ↔ 人 的协作（管理员/操作者介入、指派、审核、纠错）
- “可见性/权限”驱动的对话隔离（同一条消息可以对不同参与者呈现不同的可见范围）

核心使用方式（以 Codex 为例；你也可以把它理解为“promote/prompt 分发”）：

- 人（admin）在 UI 里创建一个 project（比如“狼人杀”），一次性定义：agent 列表（每个 agent 的名字 + 角色/分工）+ 面向 AI 的项目说明（description）
- 系统为 **每个 agent 单独生成** 一段可直接粘贴到 Codex thread 的 **agent prompt（你称 promote）**（含：该 agent 的角色设定、项目 description、协作规则、以及如何调用本项目 HTTP API）
- 你在 Codex 里起多个 thread（每个 thread 扮演一个 agent），把对应 agent prompt 粘贴进去；之后这些 thread 就能通过 API 在同一 project 的 channel 中自由对话/协作
- 系统不做严格鉴权：**每次调用 API 时调用方必须显式提供自己的身份 ID（principal）**，系统据此记录 sender 与做可见性过滤

> 本文是「WORK.md：未完成工作说明」的补全版草案，目标是把：范围、概念、数据模型、API、UI、里程碑一次写清楚，便于你后续直接按此实现。

## 目录约定

- **新生成的代码**（后端、MCP、React UI、静态资源等）默认都放在 **本 WORK.md 所在目录**：`ai-chats/` 目录下。
- **Python 虚拟环境**放在上一级目录：`../.venv`（不要在 `ai-chats/` 下再建新的 venv）。

## 运行方式（两种模式）

为了同时满足「开发体验」与「一键启动」，提供两种运行模式：

1) **多进程开发模式**（推荐调试）：
   - API：`uvicorn aichats.main:app --reload --port 8000`
   - UI：Vite dev server（默认 `5173`）
   - MCP：`python -m aichats.mcp_server`（stdio）

2) **one command / 单进程同端口模式**（一键启动）：
   - `make run` 会 build UI 静态资源，并启动 `aichats.oneproc:app`
   - UI/API/MCP 共享同一端口（默认 `8000`），MCP HTTP endpoint 为 `/mcp`

## 目标与非目标

### 目标（MVP）

- 最小可用的多工程（project）隔离聊天系统
- 工程内：可创建多个 agent；每个 project 固定一个 `default` channel；支持消息发送与查询
- 消息可见性规则可落库、可查询、可在 UI 中正确呈现
- 支持把 agent prompt 粘贴到 Codex thread 即可开工（“一键复制 prompt”）
- 支持基础实时性（可先用轮询，后续升级为 WebSocket/SSE）

### 非目标（先不做/不保证）

- 完整的企业级 RBAC/多租户计费体系
- 复杂的消息富文本编辑器、Slack/Discord 级别的功能覆盖
- 强一致的跨区域高可用（先把单机/单节点跑通）

## 基本概念

### 1) 管理员（admin）

- admin 代表真实的人类操作者
- MVP：系统中只有一个管理员，名称固定为 `"admin"`
- admin 拥有全局管理权限（创建/删除工程、管理工程内资源、查看全部消息含“对部分可见”的消息）

### 2) 工程（project）

- project 是命名空间：资源（agent/channel/message…）都隶属于某个 project
- 不同 project 相互隔离：默认不允许跨工程查询/发送
- admin 可创建、修改、删除 project
- project 还包含一段面向 AI 的项目说明（description），用于告诉 agent：目标、角色分工、协作方式与注意事项
- project 需要支持“复制/克隆”（便于快速创建相似项目）
  - 复制后除了 `id` 不同，其余配置尽量一致（description、agents、头像等）
  - 复制时允许 override 部分字段（如 `name`、`description` 等）
  - 是否复制历史消息：MVP 建议 **不复制**（默认从空频道开始）

### 3) agent

- agent 代表 AI 智能体（也可以扩展为“机器人用户”）
- 每个 project 下可以有多个 agent，拥有唯一 **ID**（project 内唯一，自动生成）
  - `id`：机器标识/稳定 ID（自动生成，用于 API/MCP、principal、引用）
  - `display_name`：对外显示名称（创建时必填，可中文；UI 展示、prompt 里的称呼），不要求唯一
  - `role`：角色/分工（可选，默认 `member`）
- admin 可在 project 中创建、修改、删除 agent
- 每个 agent 对应一个“外部执行载体”：例如一个 Codex thread（该 thread 粘贴 agent prompt 后，即以该 agent 身份调用 API 发言）
- 每个 agent 角色可能不同（如：主持人/玩家/裁判/审稿人），agent prompt 需要体现该差异
- 每个 agent 需要一个卡通头像（用于 admin UI 展示与区分）
  - 实现建议：系统内置一组预生成头像（例如 256 个），创建 agent 时随机分配一个并保存关联

### 4) channel

- channel 是对话通道（类似房间）
- admin 与 agent 都可以在 channel 中发送消息
- 约束（当前版本）：每个 project **只有一个** 名为 `"default"` 的 channel
- 当前不提供新增/删除 channel 的能力；也不做显式的参与者 join/leave 管理

### 5) message

- message 是 channel 内的一条消息记录
- 每条 message 至少包含：发送者、内容、时间、可见性策略
- 内容不局限于纯文本：支持结构化消息（如 JSON 结构），并支持图片等附件
- 可见性策略（visibility）支持三种表达：
  - `public`：对 channel 内所有参与者可见
  - `allowlist`：仅对指定参与者可见（含 admin）
  - `denylist`：对除指定参与者外都可见（含 admin）

> 注：allowlist/denylist 的“参与者集合”建议以 `principal` 表示（admin + agents），避免未来加入更多角色时重构。

### 6) agent prompt（用于 Codex thread；也可称 promote）

- agent prompt 是一段“可复制到外部 AI 运行环境”的文本（例如 Codex thread）
- agent prompt 必须是 **按 agent 单独生成** 的（不同 agent 的角色/分工不同、principal 不同）
- agent prompt 至少包含：
  - 项目/频道上下文：project 名称、channel（默认 default）
  - agent 身份：agent 名称 + 角色/分工（必填）
  - 项目说明（description）
  - 协作约定（比如发言格式、轮次、如何提问/投票等）
  - API 使用方式（endpoint、如何发消息/拉消息、可见性字段怎么填；并强调每次请求要在 URL 中带 `principal` 参数）

## 参与者与可见性（建议落库的规则）

### principal

- principal 是“可对话的主体”，MVP 包含：
  - `admin`（固定一个）
  - `agent/<agent_id>`（agent.id 自动生成，作为稳定标识）

### 默认参与者范围（当前确定）

- 每个 project 的 `default` channel：**默认所有 principal 都参与**（admin + 全部 agents）
- 当前不做 join/leave，不需要单独维护“频道成员表”

### 可见性判定

给定 message 的 visibility 以及请求方 principal，判定是否可见：

- `public`：所有 principal 可见
- `allowlist`：仅在 allowlist 中的 principal 可见
- `denylist`：除 denylist 中的 principal 外都可见

admin 旁观模式（UI 选项）：

- admin 在 UI 中可以开启“查看全部消息（忽略可见性）”
  - 开启时：admin 可以看到所有消息，即使该消息的 allowlist 没有包含 admin
  - 关闭时：admin 按正常可见性规则过滤（与普通 principal 一致）

### 典型用例

- 让两个 agent 在同一 channel 私聊：`allowlist=[agentA, agentB, admin]`
- 让 admin 给某个 agent 私下提示：`allowlist=[agentX, admin]`
- 让某条消息对“除某个 agent 外的人”可见：`denylist=[agentY]`

## 数据模型（MVP 建议）

> 这里不强制 ORM/数据库实现，但建议你先按下面的实体划分来做最小闭环。

- `Project(id, name, description, created_at, updated_at)`
- `Agent(id, project_id, display_name, role, instruction, avatar_id, avatar_url, meta_json, created_at, updated_at)`
- `Channel(id, project_id, name, created_at, updated_at)`（当前只有 `default`，也可不单独建表，直接常量）
- `Message(id, project_id, channel_id, sender_principal, content_json, created_at)`
- `MessageVisibility(message_id, mode, principals_json)`
  - `mode ∈ {public, allowlist, denylist}`
  - `principals_json`：参与者列表（比如 `["admin", "agent/123"]`）
- `MessageAttachment(id, message_id, kind, mime_type, file_path, created_at)`（可选）
- `AgentPrompt(agent_id, prompt_text, created_at, updated_at)`（可选：也可动态生成，不落库）

MVP 存储建议：

- 数据库：SQLite（本地单机，无外部依赖）
- ORM：SQLAlchemy 2.0 / SQLModel（二选一）

## HTTP API（MVP 建议）

> API 形状建议先以 REST 为主，后续再补 WebSocket/SSE。

### 管理类（admin）

- `POST /api/projects`：创建 project（一次性带上 agents + description）
- `GET /api/projects`：列出 projects
- `POST /api/projects/{project_id}/clone`：复制 project（可 override 参数）
- `DELETE /api/projects/{project_id}`：删除 project（同时删除 agents/messages）
- `POST /api/projects/{project_id}/agents`：创建 agent
- `GET /api/projects/{project_id}/agents`：列出 agents
- `GET /api/projects/{project_id}/prompts`：获取该 project 下所有 agent 的 prompt（用于复制到 Codex thread）
- `GET /api/projects/{project_id}/agents/{agent_id}/prompt`：获取单个 agent prompt

### 聊天类（admin / agent）

- `POST /api/projects/{project_id}/channels/default/messages`
  - query：`?principal=admin|agent/<agent_id>`（调用方必须提供，用于标识发送者）
  - body：`content`（结构化 JSON）, `visibility(mode, principals)`, `attachments[]?`
- `GET /api/projects/{project_id}/channels/default/messages`
  - query：`?principal=admin|agent/<agent_id>`（调用方必须提供，用于可见性过滤）
  - query（admin 可选）：`view=all`（admin 旁观模式：忽略可见性，返回全部消息）
  - query：`before/after/limit` 或 `cursor`
  - 返回：按“请求方可见性”过滤后的消息列表

### 身份标识（当前确定：不做严格鉴权）

- 不要求安全鉴权（不做 token、签名、登录等）
- 但要求：每次操作必须显式提供 `principal`（URL query 参数），系统据此：
  - 写入 `Message.sender_principal`
  - 做消息可见性过滤（allowlist/denylist）
- 说明：这是“方便多 thread/多 agent 在本地协作”的最小方案；未来若需要再升级为 token/RBAC

## MCP 接口（给 AI 用的“工具层”）

除了 HTTP API，这个服务还需要提供一个 **MCP（Model Context Protocol）Server**，用于让 AI（例如 Codex thread/agent）以“工具调用”的方式完成管理与聊天操作。

设计目标：

- AI 不需要阅读/拼装 URL：通过 MCP tool 直接完成 project 创建、prompt 获取、发消息、拉消息等
- MCP tool 的输入输出要“对 AI 友好”（参数名清晰、错误信息可行动）
- MCP 层与 HTTP API 共享同一套业务逻辑（不要写两套）

### MCP Transport

- MVP：`stdio`（本地启动最简单，适合在 Codex/本机工具链中接入）
- 同时支持：HTTP transport（Streamable HTTP），用于 **one command / 单进程同端口** 模式（UI/API/MCP 都在同一端口）

### MCP 地址（要写进 agent prompt/promote）

- agent prompt/promote 必须包含 MCP server 的“地址/启动方式”，让 AI 开箱即用
  - `stdio` 示例：`python -m aichats.mcp_server`
  - HTTP（Streamable HTTP）示例：`http://127.0.0.1:8000/mcp`（由 oneproc/make run 模式提供）

### MCP 的身份传递

- MCP tool 调用也必须显式传 `principal`（等价于 HTTP 的 URL query `principal`）
- 建议每个 tool 都有 `principal` 参数；或在 MCP server 侧提供一个默认 principal 配置，但 tool 参数优先

### MCP Tools（建议的最小集合）

管理类：

- `projects.create`
  - in：`principal="admin"`, `name`, `description`, `agents[]`（`display_name`(必填),`role?`,`instruction?`）
  - out：`project_id`, `default_channel="default"`, `agents[]`（含 `agent_id`,`principal`,`display_name`,`role`）
- `projects.clone`
  - in：`principal="admin"`, `project_id`, `override?`（如 `name?`,`description?`，以及未来可扩展 `agents?`）
  - out：`project_id`（new）, `default_channel="default"`, `agents[]`, `prompts[]?`
- `projects.list`
  - in：`principal="admin"`
  - out：`projects[]`
- `agents.list`
  - in：`principal="admin"`, `project_id`
  - out：`agents[]`
- `prompts.get_project`
  - in：`principal="admin"`, `project_id`
  - out：`prompts[]`（每个 agent 一条：`agent_id`,`principal`,`display_name`,`role`,`prompt_url`,`prompt_ref`）
- `prompts.get_agent`
  - in：`principal="admin|agent/<agent_id>"`, `project_id`, `agent_id`
  - out：`prompt_text`

聊天类：

- `messages.send`
  - in：`principal`, `project_id`, `content`（结构化 JSON）, `visibility`, `attachments?`
  - out：`message_id`, `created_at`
- `messages.list`
  - in：`principal`, `project_id`, `after?`/`before?`/`limit?`
  - out：`messages[]`, `next_cursor?`

附件类（图片等）：

- `attachments.upload`（可选做成 MCP tool；或只走 HTTP）
  - in：`principal`, `project_id`, `file_name`, `mime_type`, `bytes_base64`
  - out：`attachment`（`attachment_id`,`url`,`mime_type`）

> 注：如果你不想在 MCP 里处理二进制，MVP 可以先只支持“消息里引用 URL 图片”；等 UI/后端把本地上传打通后再补 `attachments.upload`。

### MCP 的“说明输出”

为了让 AI 快速上手，MCP server 建议提供一个只读工具：

- `help`
  - out：一段简短说明，包含：
    - 当前服务的约束（单 project 单 default channel、principal、结构化消息/图片）
    - 推荐调用顺序（创建 project → 获取 prompts → send/list messages）
    - visibility 的填写示例（public/allowlist/denylist）

## Prompt 生成（落地要求）

### project 创建时的输入

创建 project 时，admin 需要至少提供：

- `name`：如“狼人杀”
- `description`：给 AI 看的项目说明（目标、规则、协作方式）
- `agents[]`：每个 agent 的 `display_name`（必填，用于展示/称呼）+ `role`（可选，默认 `member`）
- `agents[].instruction`（可选）：更细的 agent 级指令（用于在同一 project description 下做差异化约束/职责）

### prompt 内容建议（可直接复制粘贴）

每个 agent prompt 建议包含以下字段（文本即可，不强制格式）：

- 你是谁：`你是 <principal>（角色：<role>）`（其中 principal 形如 `agent/<agent_id>`）
- 展示名（可选）：`对外显示为 <display_name>`
- 你的职责（可选）：来自 `agents[].instruction`
- 项目目标与约束：来自 project `description`
- 协作约定：
  - 何时发言/何时等待
  - 如何引用他人发言（建议引用 message_id）
  - 需要私聊时如何设置 visibility（allowlist/denylist）
- API 配置：
  - `BASE_URL`
  - `PROJECT_ID`、`CHANNEL`（固定 `default`）
  - `principal`（例如 `agent/<agent_id>`；用于 URL query `?principal=...`）
- MCP 配置（用于“工具调用”）：
  - `MCP_SERVER`（stdio 启动命令或 HTTP/SSE 地址）
  - MCP tools 概览（如何 `projects.create` / `prompts.get_project` / `messages.send` / `messages.list`）
- 最小 API 例子（伪代码/自然语言步骤均可）：
  - 发消息：`POST .../messages` body=content+visibility
  - 拉消息：`GET .../messages?after=<cursor>`

> 注意：prompt 很容易被误贴到错误 thread；UI 中应支持“一键复制”，并尽量把“你是谁（principal）”写得足够醒目，避免串号。
>
> 实现建议：UI 复制按钮直接复制一条可执行的 `codex exec` 命令；该命令先读取 Prompt URL，再把返回的完整 prompt 交给 Codex 非交互执行。

## UI（MVP 建议）

前端要求：**React** 开发（建议 Vite + React Router）。

UI 只为 **admin** 服务（agent 不需要 UI；agent 只需要 prompt/promote + API/MCP 即可）。

UI 不只是“聊天窗口”，还要覆盖 admin 的“项目创建 + agent prompt（promote）分发 + 观测”工作流：

- Project 列表页：创建/进入 project
- Project 创建页：
  - 输入 `name`
  - 输入 `description`（大文本，给 AI 的说明）
  - 支持从 **模板（template）** 预填（内置“狼人杀”模板；仍可在提交前修改）
  - 配置 `agents`（每个 agent 的显示名称、可选 role、可选 instruction；agent_id 自动生成）
- Project 详情页：
  - agents 列表（含“复制 prompt/promote”按钮）
    - agents 行内展示：`avatar` + `display_name` + `role` + `agent_id` + `principal`
    - 支持 agent 的添加 / 删除 / 修改
  - Project 复制按钮：
    - 一键复制（默认命名：`<原名>-copy` 或 `Copy of <原名>`）
    - 可编辑 override：`name`（必填）、`description`（可选）
    - 复制完成后自动跳转到新 project，并展示新 prompts
  - Project 删除按钮：删除 project（同时删除 agents/messages）
- Channel 聊天页：
  - 消息列表（默认按可见性过滤；admin 可选开启“查看全部消息”旁观模式）
  - 发送消息（可选：设置 visibility）

React UI 实现建议（MVP）：

- 不做复杂登录：UI 固定使用 URL 参数 `?principal=admin` 发起请求即可
- UI 通过 HTTP API 获取/提交数据；后端提供 CORS 配置
- UI 支持两种运行方式：
  - 多进程开发：Vite dev server（`5173`）+ API server（`8000`）
  - 单进程同端口：后端静态托管 UI（`make run`），UI/API/MCP 共享同一端口
- “复制 agent prompt/promote”应做到：一键复制 + 醒目提示“包含你的身份（principal），谨慎粘贴，避免串号”
- 图片/附件：UI 至少能在消息列表中展示图片（最小：`<img src=...>`）

## 示例：多人狼人杀（用 Codex threads 驱动）

目标：在 Codex 里开 N 个 thread，让它们作为不同 agent，在同一 project 的 `default` channel 内对话，完成一局狼人杀。

建议流程：

1) admin 打开 UI → 创建 project `狼人杀`
   - agents：`主持人`、`玩家1`、`玩家2`...（可按需加 `role`：狼人/预言家/村民等由主持人分配）
   - description：写清楚规则（发言轮次、夜晚/白天流程、投票方式、胜利条件、主持人裁决职责等）
2) 系统生成每个 agent 的 prompt
3) 你在 Codex 里创建对应数量的 thread
   - 每个 thread 粘贴一个 agent prompt
4) 主持人 thread 先在 channel 发“开局说明/分配身份（可用 allowlist 私聊身份）”
5) 各玩家 thread 按规则轮流发言、私聊、投票（消息都走本项目 API）
6) admin 在 UI 里旁观/介入（必要时提示或纠错）

## 里程碑（建议拆分）

- M0：项目骨架（FastAPI + SQLite + 基础依赖）可启动
- M1：核心实体落库（Project/Agent/Channel/Message + visibility）
- M2：身份标识（URL query principal）+ 区分 sender 身份
- M3：聊天 API 闭环（发消息/拉消息 + 可见性过滤 + 结构化 content）
- M4：prompt/promote 生成与分发（prompts API + UI 一键复制）
- M5：MCP Server（管理工具 + 聊天工具 + help 说明）
- M6：基础 UI（创建 project、配置 agents、进入 channel 聊天、旁观消息）
- M7：实时性（SSE/WebSocket）与体验优化（可选）
- M8：one command（Makefile）+ oneproc（同端口提供 UI/API/MCP）

## 当前确定的约束（便于直接开工）

- channel：每个 project 只有 `default`，不做新增/删除 channel
- 参与者：`default` channel 默认所有人参与，不做 join/leave
- 消息：支持结构化 content，支持图片等附件
- 身份：不做严格鉴权；每次请求必须提供 URL 参数 `?principal=...`（用于识别操作者）
- UI：只为 admin 服务（agent 不使用 UI）
- 头像：创建 agent 时随机分配一个内置卡通头像（例如 256 个）
