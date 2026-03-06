import type { Agent, MessageList, ProjectDetail, ProjectPrompts, ProjectSummary, Template, VisibilityMode } from './types'

const API_BASE_URL = (() => {
  const envUrl = import.meta.env.VITE_API_BASE_URL as string | undefined
  if (envUrl && envUrl.trim()) return envUrl
  // Dev mode defaults to local API server.
  if (import.meta.env.DEV) return 'http://localhost:8000'
  // Production build served by backend: use same origin.
  return window.location.origin
})()
const ADMIN_PRINCIPAL = 'admin'

function buildUrl(path: string): string {
  const base = API_BASE_URL.replace(/\/$/, '')
  const url = new URL(base + path)
  url.searchParams.set('principal', ADMIN_PRINCIPAL)
  return url.toString()
}

class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = buildUrl(path)
  const resp = await fetch(url, {
    ...init,
    headers: init?.headers ?? {},
  })

  if (!resp.ok) {
    const text = await resp.text()
    throw new ApiError(resp.status, text || resp.statusText)
  }

  const contentType = resp.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    return (await resp.json()) as T
  }
  return (await resp.text()) as unknown as T
}

export type CreateProjectAgent = {
  display_name: string
  role?: string
  instruction?: string
}

export type CreateProjectPayload = {
  name: string
  description: string
  agents: CreateProjectAgent[]
}

export type CloneProjectOverride = {
  name: string
  description?: string
}

export type CreateAgentPayload = CreateProjectAgent

export type UpdateAgentPayload = Partial<CreateProjectAgent>

export type SendMessagePayload = {
  content: unknown
  visibility?: { mode: VisibilityMode; principals?: string[] }
}

export async function listProjects(): Promise<ProjectSummary[]> {
  return await apiFetch<ProjectSummary[]>('/api/projects')
}

export async function getProject(projectId: string): Promise<ProjectDetail> {
  return await apiFetch<ProjectDetail>(`/api/projects/${encodeURIComponent(projectId)}`)
}

export async function createProject(payload: CreateProjectPayload): Promise<ProjectDetail> {
  return await apiFetch<ProjectDetail>('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function cloneProject(projectId: string, override: CloneProjectOverride): Promise<ProjectDetail> {
  return await apiFetch<ProjectDetail>(`/api/projects/${encodeURIComponent(projectId)}/clone`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ override }),
  })
}

export async function deleteProject(projectId: string): Promise<void> {
  await apiFetch<string>(`/api/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' })
}

export async function listAgents(projectId: string): Promise<Agent[]> {
  return await apiFetch<Agent[]>(`/api/projects/${encodeURIComponent(projectId)}/agents`)
}

export async function createAgent(projectId: string, payload: CreateAgentPayload): Promise<Agent> {
  return await apiFetch<Agent>(`/api/projects/${encodeURIComponent(projectId)}/agents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function getProjectPrompts(projectId: string): Promise<ProjectPrompts> {
  return await apiFetch<ProjectPrompts>(`/api/projects/${encodeURIComponent(projectId)}/prompts`)
}

export async function listTemplates(): Promise<Template[]> {
  return await apiFetch<Template[]>('/api/templates')
}

export type ListMessagesParams = { after?: number; before?: number; limit?: number; viewAll?: boolean }

export async function listMessages(projectId: string, params?: ListMessagesParams): Promise<MessageList> {
  const search = new URLSearchParams()
  if (params?.after !== undefined) search.set('after', String(params.after))
  if (params?.before !== undefined) search.set('before', String(params.before))
  if (params?.limit !== undefined) search.set('limit', String(params.limit))
  if (params?.viewAll) search.set('view', 'all')
  const qs = search.toString()
  return await apiFetch<MessageList>(`/api/projects/${encodeURIComponent(projectId)}/channels/default/messages${qs ? `?${qs}` : ''}`)
}

export async function sendMessage(projectId: string, payload: SendMessagePayload): Promise<{ message_id: number; created_at: string }> {
  return await apiFetch<{ message_id: number; created_at: string }>(`/api/projects/${encodeURIComponent(projectId)}/channels/default/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function updateAgent(projectId: string, agentId: string, payload: UpdateAgentPayload): Promise<Agent> {
  return await apiFetch<Agent>(`/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function deleteAgent(projectId: string, agentId: string): Promise<void> {
  await apiFetch<string>(`/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}`, {
    method: 'DELETE',
  })
}

export function formatApiError(err: unknown): string {
  if (err instanceof ApiError) return `HTTP ${err.status}: ${err.message}`
  if (err instanceof Error) return err.message
  return String(err)
}
