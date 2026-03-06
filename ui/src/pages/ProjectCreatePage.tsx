import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createProject, formatApiError, listTemplates } from '../api/client'
import type { Template } from '../api/types'

type AgentDraft = {
  display_name: string
  role: string
  instruction: string
}

const emptyAgent = (): AgentDraft => ({ display_name: '', role: '', instruction: '' })

export default function ProjectCreatePage() {
  const nav = useNavigate()

  const [templates, setTemplates] = useState<Template[]>([])
  const [templateId, setTemplateId] = useState<string>('')
  const [templatesLoading, setTemplatesLoading] = useState(false)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [agents, setAgents] = useState<AgentDraft[]>([emptyAgent()])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let canceled = false
    async function run() {
      try {
        setTemplatesLoading(true)
        const rows = await listTemplates()
        if (!canceled) setTemplates(rows)
      } catch {
        // ignore template load errors (still can create manually)
      } finally {
        if (!canceled) setTemplatesLoading(false)
      }
    }
    void run()
    return () => {
      canceled = true
    }
  }, [])

  useEffect(() => {
    if (!templateId) return
    const tpl = templates.find((t) => t.template_id === templateId)
    if (!tpl) return
    setName(tpl.project_name)
    setDescription(tpl.project_description)
    setAgents(
      tpl.agents.map((a) => ({
        display_name: a.display_name ?? '',
        role: a.role ?? '',
        instruction: a.instruction ?? '',
      })),
    )
  }, [templateId, templates])

  const canSubmit = useMemo(() => {
    if (!name.trim()) return false
    if (!description.trim()) return false
    if (agents.length === 0) return false
    if (agents.some((a) => !a.display_name.trim())) return false
    return true
  }, [name, description, agents])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        agents: agents.map((a) => ({
          display_name: a.display_name.trim(),
          ...(a.role.trim() ? { role: a.role.trim() } : {}),
          ...(a.instruction.trim() ? { instruction: a.instruction.trim() } : {}),
        })),
      }
      const created = await createProject(payload)
      nav(`/projects/${created.id}`)
    } catch (err) {
      setError(formatApiError(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid" style={{ gap: 14 }}>
      <div>
        <div style={{ fontSize: 20, fontWeight: 700 }}>Create project</div>
        <div className="muted" style={{ fontSize: 13, marginTop: 4, lineHeight: 1.55 }}>
          <div>
            principal 通过 URL 参数传递：<code>?principal=admin</code> / <code>?principal=agent/&lt;agent_id&gt;</code>
          </div>
          <div>
            agent 的 <code>id</code> / <code>principal</code> 由系统自动生成；创建时只需填写 <code>agent.display_name</code>（必填）与 <code>agent.role</code>（可选）。
          </div>
        </div>
      </div>

      {error ? (
        <div className="card">
          <div className="card-body">
            <div style={{ fontWeight: 700, color: 'var(--danger)' }}>Create failed</div>
            <div className="muted" style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>
              {error}
            </div>
          </div>
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="grid" style={{ gap: 12 }}>
        <div className="grid grid-2">
          <div className="grid" style={{ gap: 8 }}>
            <label className="muted" style={{ fontSize: 12 }}>
              Project name <code>project.name</code>
            </label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. werewolf" />
          </div>
          <div className="grid" style={{ gap: 8 }}>
            <label className="muted" style={{ fontSize: 12 }}>
              Agents count
            </label>
            <div className="row">
              <span className="pill">{agents.length}</span>
              <button type="button" className="btn" onClick={() => setAgents((prev) => [...prev, emptyAgent()])}>
                + Add agent
              </button>
            </div>
          </div>
        </div>

        <div className="grid" style={{ gap: 8 }}>
          <label className="muted" style={{ fontSize: 12 }}>
            Template <code>template_id</code> (optional)
          </label>
          <select
            className="select"
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            disabled={templatesLoading || templates.length === 0}
          >
            <option value="">Blank</option>
            {templates.map((t) => (
              <option key={t.template_id} value={t.template_id}>
                {t.name} ({t.template_id})
              </option>
            ))}
          </select>
          <div className="muted" style={{ fontSize: 12 }}>
            {templatesLoading ? 'Loading templates…' : templates.length > 0 ? '选择模板会自动预填内容，仍可在提交前修改。' : '（模板列表不可用，仍可手动创建）'}
          </div>
        </div>

        <div className="grid" style={{ gap: 8 }}>
          <label className="muted" style={{ fontSize: 12 }}>
            Description (for AI) <code>project.description</code>
          </label>
          <textarea
            className="textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="目标、规则、协作方式、注意事项…"
          />
        </div>

      <div className="card">
        <div className="card-body">
          <div className="row-between">
            <div style={{ fontWeight: 700 }}>Agents</div>
            <div className="muted" style={{ fontSize: 12 }}>
              创建后将自动生成每个 agent 的 <code>agent_id</code>（用于 principal）
            </div>
          </div>
          <div className="divider" />

          <div className="grid" style={{ gap: 10 }}>
            {agents.map((a, idx) => (
              <div key={idx} className="card" style={{ boxShadow: 'none' }}>
                <div className="card-body">
                  <div className="row-between">
                    <div className="row" style={{ gap: 10 }}>
                      <span className="pill">#{idx + 1}</span>
                      <div className="row" style={{ gap: 8 }}>
                        <div
                          className="avatar"
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 10,
                            display: 'grid',
                            placeItems: 'center',
                            fontSize: 12,
                            fontWeight: 800,
                          }}
                          aria-label="avatar (preview)"
                          title="avatar (preview)"
                        >
                          ?
                        </div>
                        <span style={{ fontWeight: 700, fontSize: 13 }}>{a.display_name.trim() ? a.display_name.trim() : '(display_name)'}</span>
                      </div>
                      <span className="muted" style={{ fontSize: 12 }}>
                        Principal: <code>agent/&lt;agent_id&gt;</code>
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => setAgents((prev) => prev.filter((_, i) => i !== idx))}
                      disabled={agents.length <= 1}
                    >
                      Remove
                    </button>
                  </div>

                  <div className="grid grid-2" style={{ marginTop: 10 }}>
                    <div className="grid" style={{ gap: 8 }}>
                      <label className="muted" style={{ fontSize: 12 }}>
                        Display name <code>agent.display_name</code>
                      </label>
                      <input
                        className="input"
                        value={a.display_name}
                        onChange={(e) =>
                          setAgents((prev) => prev.map((x, i) => (i === idx ? { ...x, display_name: e.target.value } : x)))
                        }
                        placeholder="e.g. 玩家1"
                      />
                    </div>
                    <div className="grid" style={{ gap: 8 }}>
                      <label className="muted" style={{ fontSize: 12 }}>
                        Role <code>agent.role</code> (optional)
                      </label>
                      <input
                        className="input"
                        value={a.role}
                        onChange={(e) =>
                          setAgents((prev) => prev.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x)))
                        }
                        placeholder="e.g. player"
                      />
                    </div>
                  </div>

                  <div style={{ marginTop: 10 }}>
                    <label className="muted" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
                      Instruction <code>agent.instruction</code> (optional)
                    </label>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 80 }}
                      value={a.instruction}
                        onChange={(e) =>
                          setAgents((prev) => prev.map((x, i) => (i === idx ? { ...x, instruction: e.target.value } : x)))
                        }
                        placeholder="instruction (optional)"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

          <div className="divider" />

          <div className="row-between">
            <div className="muted" style={{ fontSize: 12 }}>
              创建后可在 Project 页面一键复制每个 agent 的 Codex 命令，直接启动对应 agent。
            </div>
            <button type="submit" className="btn btn-primary" disabled={!canSubmit || submitting}>
              {submitting ? 'Creating…' : 'Create project'}
            </button>
          </div>
          </div>
        </div>
      </form>
    </div>
  )
}
