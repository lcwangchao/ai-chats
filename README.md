# ai-chats

按 `WORK.md` 实现的 MVP：FastAPI + SQLite 后端、MCP(stdio) 工具层、React 管理 UI（admin）。

## 一键运行（单进程，同端口）

`make run` 会自动 build UI 静态资源，并启动一个 Python 服务进程，同时提供：

- UI：`http://127.0.0.1:8000/`
- HTTP API：`http://127.0.0.1:8000/api/...`
- MCP（HTTP transport / Streamable HTTP）：`http://127.0.0.1:8000/mcp`

```bash
cd /Users/wangchao/Code/python/agents/ai-chats
make run
```

可覆盖端口：`make run PORT=8001`。

## 运行（开发模式，多进程）

### 1) 启动后端 API

在仓库根目录已存在 `../.venv`，推荐先激活它：

```bash
cd /Users/wangchao/Code/python/agents
source .venv/bin/activate
cd ai-chats
uvicorn aichats.main:app --reload --port 8000
```

后端默认使用 `ai-chats/.data/aichats.sqlite3`。

### 2) 启动 React UI

```bash
cd /Users/wangchao/Code/python/agents/ai-chats/ui
npm install
npm run dev
```

UI 默认跑在 `http://localhost:5173`，并通过 `VITE_API_BASE_URL`（默认 `http://localhost:8000`）调用后端。

### 3) 启动 MCP Server（stdio）

```bash
cd /Users/wangchao/Code/python/agents
source .venv/bin/activate
cd ai-chats
python -m aichats.mcp_server
```

## 主要约束（MVP）

- 每个 project 只有一个 channel：`default`
- 不做严格鉴权：每次请求必须在 URL 中携带 `?principal=...`（例如 `admin` 或 `agent/<agent_id>`）
- agent 的 `id` / `principal` 自动生成；创建时仅需填写 `display_name`（必填）与 `role`（可选）
- visibility：`public | allowlist | denylist`
- UI 只服务 `admin`
- UI 提供每个 agent 的 Prompt URL，并可一键复制可直接运行的 `codex exec` 命令；该命令会先拉取完整 prompt 再启动 agent
- 支持删除 project（会同时删除 agents/messages）
