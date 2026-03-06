import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { cloneProject, createAgent, deleteAgent, deleteProject, formatApiError, getProject, getProjectPrompts, updateAgent } from '../api/client'
import type { Agent, Prompt, ProjectDetail } from '../api/types'

function Overlay({
  title,
  children,
  onClose,
}: {
  title: string
  children: React.ReactNode
  onClose: () => void
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.55)',
        display: 'grid',
        placeItems: 'center',
        padding: 18,
        zIndex: 50,
      }}
    >
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: 'min(980px, 100%)' }}>
        <div className="card-body">
          <div className="row-between">
            <div style={{ fontWeight: 800 }}>{title}</div>
            <button className="btn" onClick={onClose} type="button">
              Close
            </button>
          </div>
          <div className="divider" />
          {children}
        </div>
      </div>
    </div>
  )
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export default function ProjectDetailPage() {
  const { projectId } = useParams()
  const nav = useNavigate()

  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [prompts, setPrompts] = useState<Prompt[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [promptModal, setPromptModal] = useState<{ title: string; text: string } | null>(null)
  const [promptModalCopied, setPromptModalCopied] = useState(false)
  const [copiedPromptAgentIds, setCopiedPromptAgentIds] = useState<Set<string>>(new Set())
  const [agentModal, setAgentModal] = useState<{
    mode: 'create' | 'edit'
    agentId?: string
    display_name: string
    role: string
    instruction: string
  } | null>(null)
  const [agentSubmitting, setAgentSubmitting] = useState(false)

  const [cloneModalOpen, setCloneModalOpen] = useState(false)
  const [cloneName, setCloneName] = useState('')
  const [cloneDescription, setCloneDescription] = useState('')
  const [cloneSubmitting, setCloneSubmitting] = useState(false)

  useEffect(() => {
    setPromptModalCopied(false)
  }, [promptModal?.text])

  useEffect(() => {
    if (!projectId) return
    const pid = projectId
    let canceled = false
    async function run() {
      try {
        setLoading(true)
        setError(null)
        const detail = await getProject(pid)
        const promptsResp = await getProjectPrompts(pid)
        if (canceled) return
        setProject(detail)
        setPrompts(promptsResp.prompts)
        setCloneName(`${detail.name}-copy`)
        setCloneDescription(detail.description)
      } catch (err) {
        if (!canceled) setError(formatApiError(err))
      } finally {
        if (!canceled) setLoading(false)
      }
    }
    void run()
    return () => {
      canceled = true
    }
  }, [projectId])

  const promptByAgentId = useMemo(() => {
    const map = new Map<string, Prompt>()
    for (const p of prompts ?? []) map.set(p.agent_id, p)
    return map
  }, [prompts])

  if (!projectId) return <div className="muted">Missing project id.</div>
  if (loading) return <div className="muted">Loading…</div>
  if (error) {
    return (
      <div className="card">
        <div className="card-body">
          <div style={{ fontWeight: 700, color: 'var(--danger)' }}>Failed to load</div>
          <div className="muted" style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>
            {error}
          </div>
          <div className="divider" />
          <Link className="btn" to="/">
            Back
          </Link>
        </div>
      </div>
    )
  }
  if (!project) return <div className="muted">Not found.</div>

  function agentTitle(a: Agent): string {
    return a.display_name || '(no display_name)'
  }

  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="row-between">
        <div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{project.name}</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
            <span className="pill">Project ID: {project.id}</span>
          </div>
        </div>
        <div className="row" style={{ gap: 10 }}>
          <Link className="btn" to={`/projects/${project.id}/chat`}>
            Open chat
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => setCloneModalOpen(true)}>
            Clone
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={async () => {
              const ok = window.confirm(`Delete project ${project.name}? This will also delete agents and messages.`)
              if (!ok) return
              try {
                setError(null)
                await deleteProject(project.id)
                nav('/')
              } catch (err) {
                setError(formatApiError(err))
              }
            }}
          >
            Delete project
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-body">
          <div style={{ fontWeight: 700 }}>Description</div>
          <div className="muted" style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>
            {project.description || '—'}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-body">
          <div style={{ fontWeight: 700 }}>How to run</div>
          <div className="divider" />
          <div className="grid" style={{ gap: 10 }}>
            <div className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
              <div>
                1) 为每个 agent 新建一个独立的 AI thread（例如 Codex thread）。
              </div>
              <div>
                2) 点击下方每个 agent 的 <b>Copy codex cmd</b>，把命令粘贴到终端里直接运行。
              </div>
              <div>
                3) 该命令会自动拉取 Prompt URL 返回的完整 prompt，然后直接用 <code>codex exec</code> 启动对应 agent，不需要额外交互。
              </div>
              <div>
                4) 建议每个 agent 启动后在频道回复一次 READY（带上自己的 display name），方便法官/管理员确认“人已到齐”。
              </div>
            </div>
            <div className="row" style={{ gap: 10 }}>
              <Link className="btn" to={`/projects/${project.id}/chat`}>
                Open admin chat
              </Link>
              <button
                className="btn"
                type="button"
                onClick={() => {
                  setPromptModal({
                    title: 'Tip',
                    text: 'Copy codex cmd 实际会先读取 Prompt URL，再把返回的完整 prompt 交给 codex exec。若外部环境无法访问 Prompt URL，可让 admin 打开 Prompt URL 并将返回内容粘贴过去。',
                  })
                }}
              >
                Prompt URL tip
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-body">
          <div className="row-between">
            <div style={{ fontWeight: 700 }}>Agents</div>
            <div className="row" style={{ gap: 10 }}>
              <div className="muted" style={{ fontSize: 12 }}>
                复制可直接运行的 Codex 命令
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  setAgentModal({
                    mode: 'create',
                    display_name: '',
                    role: '',
                    instruction: '',
                  })
                }
              >
                + Add agent
              </button>
            </div>
          </div>
          <div className="divider" />

          <div className="grid grid-2">
            {project.agents.map((a) => {
              const prompt = promptByAgentId.get(a.id)
              const copied = copiedPromptAgentIds.has(a.id)
              return (
                <div key={a.id} className="card" style={{ boxShadow: 'none' }}>
                  <div className="card-body">
                    <div className="row-between">
                      <div className="row" style={{ gap: 10 }}>
                        <img className="avatar" src={a.avatar_url} alt="avatar" />
                        <div>
                          <div style={{ fontWeight: 800 }}>
                            {agentTitle(a)}{' '}
                            <span className="pill" style={{ marginLeft: 6 }}>
                              {a.role || 'member'}
                            </span>
                          </div>
                          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                            <div>
                              Agent ID: <code>{a.id}</code>
                            </div>
                            <div>
                              Principal: <code>{a.principal}</code>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="row" style={{ gap: 8 }}>
                        <button
                          type="button"
                          className="btn"
                          disabled={!prompt}
                          style={copied ? { borderColor: 'rgba(20,184,166,0.9)', color: 'var(--accent-2)' } : undefined}
                          onClick={async () => {
                            if (!prompt) return
                            const ok = await copyToClipboard(prompt.prompt_ref)
                            if (ok) {
                              setCopiedPromptAgentIds((prev) => new Set([...prev, a.id]))
                              return
                            }
                            setPromptModal({ title: `${agentTitle(a)} codex command`, text: prompt.prompt_ref })
                          }}
                        >
                          {copied ? 'Copied ✓' : 'Copy codex cmd'}
                        </button>
                        <button
                          type="button"
                          className="btn"
                          disabled={!prompt}
                          onClick={() => {
                            if (!prompt) return
                            window.open(prompt.prompt_url, '_blank', 'noopener,noreferrer')
                          }}
                        >
                          Prompt URL
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            setAgentModal({
                              mode: 'edit',
                              agentId: a.id,
                              display_name: a.display_name ?? '',
                              role: a.role ?? '',
                              instruction: a.instruction ?? '',
                            })
                          }
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={async () => {
                            const ok = window.confirm(`Delete agent ${agentTitle(a)}?`)
                            if (!ok) return
                            try {
                              setError(null)
                              await deleteAgent(project.id, a.id)
                              setProject((prev) => {
                                if (!prev) return prev
                                return { ...prev, agents: prev.agents.filter((x) => x.id !== a.id) }
                              })
                              setPrompts((prev) => (prev ? prev.filter((p) => p.agent_id !== a.id) : prev))
                            } catch (err) {
                              setError(formatApiError(err))
                            }
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    {a.instruction ? (
                      <div className="muted" style={{ marginTop: 10, whiteSpace: 'pre-wrap', fontSize: 13 }}>
                        {a.instruction}
                      </div>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {promptModal ? (
        <Overlay
          title={promptModal.title}
          onClose={() => {
            setPromptModal(null)
          }}
        >
          <div className="row-between">
              <div className="muted" style={{ fontSize: 12 }}>
                若浏览器 Clipboard 被禁用，可在此手动复制 Codex 命令
              </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                const ok = await copyToClipboard(promptModal.text)
                if (!ok) return
                setPromptModalCopied(true)
              }}
            >
              {promptModalCopied ? 'Copied ✓' : 'Copy'}
            </button>
          </div>
          <textarea className="textarea" readOnly value={promptModal.text} style={{ marginTop: 10, minHeight: 320 }} />
        </Overlay>
      ) : null}

      {agentModal ? (
        <Overlay
          title={agentModal.mode === 'create' ? 'Add agent' : 'Edit agent'}
          onClose={() => {
            if (agentSubmitting) return
            setAgentModal(null)
          }}
        >
          <form
            className="grid"
            style={{ gap: 10 }}
            onSubmit={async (e) => {
              e.preventDefault()
              if (!agentModal.display_name.trim()) return
              try {
                setAgentSubmitting(true)
                setError(null)
                if (agentModal.mode === 'create') {
                  const created = await createAgent(project.id, {
                    display_name: agentModal.display_name.trim(),
                    ...(agentModal.role.trim() ? { role: agentModal.role.trim() } : {}),
                    ...(agentModal.instruction.trim() ? { instruction: agentModal.instruction.trim() } : {}),
                  })
                  setProject((prev) => {
                    if (!prev) return prev
                    return { ...prev, agents: [...prev.agents, created] }
                  })
                } else if (agentModal.mode === 'edit' && agentModal.agentId) {
                  const updated = await updateAgent(project.id, agentModal.agentId, {
                    display_name: agentModal.display_name.trim(),
                    ...(agentModal.role.trim() ? { role: agentModal.role.trim() } : { role: '' }),
                    instruction: agentModal.instruction,
                  })
                  setProject((prev) => {
                    if (!prev) return prev
                    return {
                      ...prev,
                      agents: prev.agents.map((x) => (x.id === updated.id ? updated : x)),
                    }
                  })
                }

                const promptsResp = await getProjectPrompts(project.id)
                setPrompts(promptsResp.prompts)
                setAgentModal(null)
              } catch (err) {
                setError(formatApiError(err))
              } finally {
                setAgentSubmitting(false)
              }
            }}
          >
            {agentModal.mode === 'edit' && agentModal.agentId ? (
              <div className="row" style={{ gap: 10 }}>
                {(() => {
                  const a = project.agents.find((x) => x.id === agentModal.agentId)
                  return a ? <img className="avatar" src={a.avatar_url} alt="avatar" /> : <div className="avatar" aria-label="avatar" />
                })()}
                <div className="muted" style={{ fontSize: 12 }}>
                  Agent ID: <code>{agentModal.agentId}</code>
                </div>
              </div>
            ) : (
              <div className="muted" style={{ fontSize: 12 }}>
                Agent ID / principal 会在创建后自动生成
              </div>
            )}

            <div className="grid grid-2" style={{ gap: 10 }}>
              <div className="grid" style={{ gap: 8 }}>
                <label className="muted" style={{ fontSize: 12 }}>
                  Display name <code>agent.display_name</code>
                </label>
                <input
                  className="input"
                  value={agentModal.display_name}
                  onChange={(e) => setAgentModal((prev) => (prev ? { ...prev, display_name: e.target.value } : prev))}
                  placeholder="e.g. 玩家1"
                />
              </div>
              <div className="grid" style={{ gap: 8 }}>
                <label className="muted" style={{ fontSize: 12 }}>
                  Role <code>agent.role</code> (optional)
                </label>
                <input
                  className="input"
                  value={agentModal.role}
                  onChange={(e) => setAgentModal((prev) => (prev ? { ...prev, role: e.target.value } : prev))}
                  placeholder="e.g. player"
                />
              </div>
            </div>

            <div className="grid" style={{ gap: 8 }}>
              <label className="muted" style={{ fontSize: 12 }}>
                Instruction <code>agent.instruction</code> (optional)
              </label>
              <textarea
                className="textarea"
                style={{ minHeight: 120 }}
                value={agentModal.instruction}
                onChange={(e) => setAgentModal((prev) => (prev ? { ...prev, instruction: e.target.value } : prev))}
                placeholder="补充规则/注意事项/风格约束…"
              />
            </div>

            <div className="row-between">
              <div className="muted" style={{ fontSize: 12 }}>
                {agentModal.mode === 'create' ? '创建后会自动生成 Prompt URL 与 Codex 命令' : '保存后 Prompt URL 与 Codex 命令会随之更新'}
              </div>
              <button type="submit" className="btn btn-primary" disabled={agentSubmitting || !agentModal.display_name.trim()}>
                {agentSubmitting ? 'Saving…' : agentModal.mode === 'create' ? 'Create' : 'Save'}
              </button>
            </div>
          </form>
        </Overlay>
      ) : null}

      {cloneModalOpen ? (
        <Overlay title="Clone project" onClose={() => setCloneModalOpen(false)}>
          <div className="grid" style={{ gap: 10 }}>
            <div className="grid" style={{ gap: 8 }}>
              <label className="muted" style={{ fontSize: 12 }}>
                New name
              </label>
              <input className="input" value={cloneName} onChange={(e) => setCloneName(e.target.value)} />
            </div>
            <div className="grid" style={{ gap: 8 }}>
              <label className="muted" style={{ fontSize: 12 }}>
                Description (override)
              </label>
              <textarea className="textarea" value={cloneDescription} onChange={(e) => setCloneDescription(e.target.value)} />
            </div>
            <div className="row-between">
              <div className="muted" style={{ fontSize: 12 }}>
                复制只拷贝项目配置（description + agents），不会复制历史消息
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!cloneName.trim() || cloneSubmitting}
                onClick={async () => {
                  try {
                    setCloneSubmitting(true)
                    const cloned = await cloneProject(project.id, {
                      name: cloneName.trim(),
                      ...(cloneDescription.trim() ? { description: cloneDescription.trim() } : {}),
                    })
                    setCloneModalOpen(false)
                    nav(`/projects/${cloned.id}`)
                  } catch (err) {
                    setError(formatApiError(err))
                  } finally {
                    setCloneSubmitting(false)
                  }
                }}
              >
                {cloneSubmitting ? 'Cloning…' : 'Clone'}
              </button>
            </div>
          </div>
        </Overlay>
      ) : null}
    </div>
  )
}
