export type VisibilityMode = 'public' | 'allowlist' | 'denylist'

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

export interface Visibility {
  mode: VisibilityMode
  principals: string[]
}

export interface Agent {
  id: string
  display_name: string | null
  role: string
  instruction: string | null
  avatar_id: number
  avatar_url: string
  principal: string
}

export interface ProjectSummary {
  id: string
  name: string
  description: string
  created_at: string
  updated_at: string
}

export interface ProjectDetail extends ProjectSummary {
  agents: Agent[]
  default_channel: 'default'
}

export interface Prompt {
  agent_id: string
  principal: string
  display_name: string | null
  role: string
  prompt_url: string
  prompt_ref: string
}

export interface ProjectPrompts {
  project_id: string
  prompts: Prompt[]
}

export interface Template {
  template_id: string
  name: string
  description: string | null
  project_name: string
  project_description: string
  agents: Array<{
    display_name: string
    role: string | null
    instruction: string | null
  }>
}

export interface Message {
  id: number
  sender_principal: string
  content: JsonValue
  visibility: Visibility
  created_at: string
}

export interface MessageList {
  messages: Message[]
  next_cursor: number | null
}
