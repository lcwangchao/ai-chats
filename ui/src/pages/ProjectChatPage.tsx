import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { formatApiError, getProject, listMessages, sendMessage } from '../api/client'
import type { JsonValue, Message, ProjectDetail, Visibility, VisibilityMode } from '../api/types'

type PrincipalOption = {
  principal: string
  display_name: string
  avatar_url: string | null
}

const AUTOSCROLL_THRESHOLD_PX = 72

function asText(content: JsonValue): string | null {
  if (typeof content === 'string') return content
  if (typeof content !== 'object' || content === null) return null
  if (Array.isArray(content)) return null
  const maybeType = (content as Record<string, unknown>).type
  if (maybeType !== 'text') return null
  const text = (content as Record<string, unknown>).text
  return typeof text === 'string' ? text : null
}

function asImageUrl(content: JsonValue): string | null {
  if (typeof content !== 'object' || content === null || Array.isArray(content)) return null
  const maybeType = (content as Record<string, unknown>).type
  if (maybeType === 'image') {
    const url = (content as Record<string, unknown>).url
    if (typeof url === 'string' && url) return url
  }
  const imageUrl = (content as Record<string, unknown>).image_url
  if (typeof imageUrl === 'string' && imageUrl) return imageUrl
  return null
}

function VisibilityPill({ visibility }: { visibility: Visibility }) {
  const color = visibility.mode === 'public' ? 'rgba(20,184,166,0.12)' : 'rgba(37,99,235,0.12)'
  return (
    <span className="pill" style={{ background: color }}>
      {visibility.mode}
      {visibility.mode !== 'public' ? ` (${visibility.principals.length})` : ''}
    </span>
  )
}

function Avatar({ url, label }: { url: string | null; label: string }) {
  if (url) {
    return <img className="avatar" src={url} alt={label} style={{ width: 28, height: 28, borderRadius: 10 }} />
  }
  return (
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
      aria-label={label}
      title={label}
    >
      {label.slice(0, 1).toUpperCase()}
    </div>
  )
}

function MessageRow({
  msg,
  sender,
  principalIndex,
}: {
  msg: Message
  sender: PrincipalOption
  principalIndex: Map<string, PrincipalOption>
}) {
  const text = asText(msg.content)
  const imageUrl = asImageUrl(msg.content)
  const visibilityTargets =
    msg.visibility.mode === 'public'
      ? []
      : msg.visibility.principals.map((p) => {
          const opt = principalIndex.get(p)
          return {
            principal: p,
            display_name: opt?.display_name ?? p,
            avatar_url: opt?.avatar_url ?? null,
          }
        })
  return (
    <div className="card" style={{ boxShadow: 'none' }}>
      <div className="card-body">
        <div className="row-between" style={{ alignItems: 'flex-start' }}>
          <div className="row" style={{ gap: 10, alignItems: 'center' }}>
            <span className="pill">#{msg.id}</span>
            <Avatar url={sender.avatar_url} label={sender.display_name} />
            <div>
              <div style={{ fontWeight: 800 }}>{sender.display_name}</div>
              <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                <code>{msg.sender_principal}</code>
              </div>
            </div>
            <VisibilityPill visibility={msg.visibility} />
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            {new Date(msg.created_at).toLocaleString()}
          </div>
        </div>

        {msg.visibility.mode !== 'public' ? (
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <span className="muted" style={{ fontSize: 12 }}>
              {msg.visibility.mode === 'allowlist' ? 'Visible to' : 'Hidden from'}:
            </span>
            {visibilityTargets.length > 0 ? (
              <div className="row" style={{ gap: 8 }}>
                {visibilityTargets.map((t) => (
                  <span key={t.principal} className="pill" style={{ color: 'var(--text)' }}>
                    <Avatar url={t.avatar_url} label={t.display_name} />
                    <span style={{ fontWeight: 700 }}>{t.display_name}</span>
                  </span>
                ))}
              </div>
            ) : (
              <span className="muted" style={{ fontSize: 12 }}>
                —
              </span>
            )}
          </div>
        ) : null}

        <div style={{ marginTop: 10 }}>
          {imageUrl ? (
            <img src={imageUrl} alt="attachment" style={{ maxWidth: '100%', borderRadius: 12, border: '1px solid var(--border)' }} />
          ) : text ? (
            <div style={{ whiteSpace: 'pre-wrap' }}>{text}</div>
          ) : (
            <pre
              style={{
                margin: 0,
                padding: 12,
                borderRadius: 12,
                border: '1px solid var(--border)',
                background: 'var(--panel-2)',
                overflow: 'auto',
              }}
            >
              {JSON.stringify(msg.content, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </div>
  )
}

export default function ProjectChatPage() {
  const { projectId } = useParams()

  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [viewAll, setViewAll] = useState(true)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [text, setText] = useState('')
  const [visibilityMode, setVisibilityMode] = useState<VisibilityMode>('public')
  const [visibilityPrincipals, setVisibilityPrincipals] = useState<string[]>(['admin'])
  const [sending, setSending] = useState(false)

  const [followLatest, setFollowLatest] = useState(true)
  const [newMessages, setNewMessages] = useState(0)

  const pollRef = useRef<number | null>(null)
  const cursorRef = useRef<number | null>(null)
  const prevMessageCountRef = useRef(0)
  const followLatestRef = useRef(true)
  const messagesScrollRef = useRef<HTMLDivElement | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const principalOptions = useMemo<PrincipalOption[]>(() => {
    const opts: PrincipalOption[] = [{ principal: 'admin', display_name: 'admin', avatar_url: null }]
    for (const a of project?.agents ?? []) {
      opts.push({
        principal: a.principal,
        display_name: a.display_name || '(no display_name)',
        avatar_url: a.avatar_url,
      })
    }
    return opts
  }, [project?.agents])

  const principalIndex = useMemo(() => {
    const map = new Map<string, PrincipalOption>()
    for (const o of principalOptions) map.set(o.principal, o)
    return map
  }, [principalOptions])

  useEffect(() => {
    if (!projectId) return
    const pid = projectId
    let canceled = false
    async function run() {
      try {
        setLoading(true)
        setError(null)
        const detail = await getProject(pid)
        if (canceled) return
        setProject(detail)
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

  useEffect(() => {
    if (!projectId) return
    const pid = projectId
    let canceled = false

    async function fetchSince(after?: number) {
      try {
        const out = await listMessages(pid, { after, limit: 100, viewAll })
        if (canceled) return
        if (out.messages.length > 0) {
          setMessages((prev) => {
            const seen = new Set(prev.map((m) => m.id))
            const merged = [...prev]
            for (const m of out.messages) {
              if (!seen.has(m.id)) merged.push(m)
            }
            return merged
          })
        }
        if (out.next_cursor !== null) {
          setCursor(out.next_cursor)
          cursorRef.current = out.next_cursor
        }
      } catch (err) {
        if (!canceled) setError(formatApiError(err))
      }
    }

    // reset on viewAll change
    setMessages([])
    setCursor(null)
    cursorRef.current = null
    prevMessageCountRef.current = 0
    followLatestRef.current = true
    setFollowLatest(true)
    setNewMessages(0)
    void fetchSince(undefined)

    if (pollRef.current) window.clearInterval(pollRef.current)
    pollRef.current = window.setInterval(() => {
      void fetchSince(cursorRef.current ?? undefined)
    }, 1500)

    return () => {
      canceled = true
      if (pollRef.current) window.clearInterval(pollRef.current)
      pollRef.current = null
    }
  }, [projectId, viewAll])

  function isNearBottom(el: HTMLDivElement): boolean {
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    return distance <= AUTOSCROLL_THRESHOLD_PX
  }

  function scrollToBottom(behavior: ScrollBehavior = 'auto') {
    bottomRef.current?.scrollIntoView({ behavior, block: 'end' })
  }

  useEffect(() => {
    const currentCount = messages.length
    const prevCount = prevMessageCountRef.current

    if (currentCount === 0) {
      prevMessageCountRef.current = 0
      setNewMessages(0)
      return
    }

    if (currentCount > prevCount) {
      const added = currentCount - prevCount
      if (followLatestRef.current) {
        setNewMessages(0)
        requestAnimationFrame(() => scrollToBottom())
      } else {
        setNewMessages((n) => n + added)
      }
    }

    prevMessageCountRef.current = currentCount
  }, [messages.length])

  function effectiveVisibility(): { mode: VisibilityMode; principals: string[] } {
    if (visibilityMode === 'public') return { mode: 'public', principals: [] }
    return { mode: visibilityMode, principals: visibilityPrincipals }
  }

  if (!projectId) return <div className="muted">Missing project id.</div>

  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="row-between">
        <div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>Chat</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            Channel: <code>default</code>
          </div>
        </div>
        <div className="row" style={{ gap: 10 }}>
          <label className="row" style={{ gap: 8 }}>
            <input
              type="checkbox"
              checked={viewAll}
              onChange={(e) => setViewAll(e.target.checked)}
              style={{ transform: 'translateY(1px)' }}
            />
            <span className="muted" style={{ fontSize: 13 }}>
              admin view=all
            </span>
          </label>
          <Link className="btn" to={`/projects/${projectId}`}>
            Back
          </Link>
        </div>
      </div>

      {loading ? <div className="muted">Loading project…</div> : null}
      {error ? (
        <div className="card">
          <div className="card-body">
            <div style={{ fontWeight: 800, color: 'var(--danger)' }}>Error</div>
            <div className="muted" style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>
              {error}
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid grid-2" style={{ gap: 14, alignItems: 'start' }}>
        <div className="card">
          <div className="card-body">
            <div className="row-between">
              <div style={{ fontWeight: 700 }}>Messages</div>
              <div className="row" style={{ gap: 10 }}>
                <span className="pill">
                  {messages.length} {cursor !== null ? `cursor=${cursor}` : ''}
                </span>
                {project ? <span className="pill">agents={project.agents.length}</span> : null}
              </div>
            </div>
            <div className="divider" />

            <div style={{ position: 'relative' }}>
              <div
                ref={messagesScrollRef}
                onScroll={() => {
                  const el = messagesScrollRef.current
                  if (!el) return
                  const nearBottom = isNearBottom(el)
                  if (nearBottom) {
                    if (!followLatestRef.current) {
                      followLatestRef.current = true
                      setFollowLatest(true)
                    }
                    setNewMessages(0)
                  } else if (followLatestRef.current) {
                    followLatestRef.current = false
                    setFollowLatest(false)
                  }
                }}
                style={{
                  height: '70vh',
                  overflow: 'auto',
                  paddingRight: 6,
                }}
              >
                <div className="grid" style={{ gap: 10 }}>
                  {messages.map((m) => (
                    <MessageRow
                      key={m.id}
                      msg={m}
                      principalIndex={principalIndex}
                      sender={
                        principalIndex.get(m.sender_principal) ?? {
                          principal: m.sender_principal,
                          display_name: m.sender_principal,
                          avatar_url: null,
                        }
                      }
                    />
                  ))}
                  {messages.length === 0 ? <div className="muted">No messages yet.</div> : null}
                  <div ref={bottomRef} />
                </div>
              </div>

              {!followLatest && newMessages > 0 ? (
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => {
                    followLatestRef.current = true
                    setFollowLatest(true)
                    setNewMessages(0)
                    requestAnimationFrame(() => scrollToBottom('smooth'))
                  }}
                  style={{
                    position: 'absolute',
                    right: 12,
                    bottom: 12,
                    boxShadow: 'var(--shadow)',
                  }}
                >
                  {newMessages} new {newMessages === 1 ? 'message' : 'messages'} ↓
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', height: 'min(70vh, 720px)' }}>
            <div className="row-between">
              <div style={{ fontWeight: 700 }}>Send message</div>
              <div className="row" style={{ gap: 8 }}>
                <Avatar url={null} label="admin" />
                <span className="pill">
                  <span style={{ fontWeight: 700 }}>admin</span> <span className="muted">(principal)</span>
                </span>
              </div>
            </div>
            <div className="divider" />

            <div style={{ flex: 1, overflow: 'auto', minHeight: 0, paddingRight: 6 }}>
              <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message…" />

              <div className="grid" style={{ marginTop: 10, gap: 10 }}>
                <div className="grid" style={{ gap: 8 }}>
                  <label className="muted" style={{ fontSize: 12 }}>
                    Visibility mode
                  </label>
                  <select
                    className="select"
                    value={visibilityMode}
                    onChange={(e) => {
                      const next = e.target.value as VisibilityMode
                      setVisibilityMode(next)
                      if (next === 'public') setVisibilityPrincipals([])
                      if (next === 'allowlist' && visibilityPrincipals.length === 0) setVisibilityPrincipals(['admin'])
                    }}
                  >
                    <option value="public">public</option>
                    <option value="allowlist">allowlist</option>
                    <option value="denylist">denylist</option>
                  </select>
                  <div className="muted" style={{ fontSize: 12 }}>
                    allowlist/denylist 需要至少选择 1 个 principal
                  </div>
                </div>

                <div className="grid" style={{ gap: 8 }}>
                  <label className="muted" style={{ fontSize: 12 }}>
                    Principals
                  </label>
                  <div className="card" style={{ boxShadow: 'none' }}>
                    <div className="card-body" style={{ padding: 12 }}>
                      <div className="grid" style={{ gap: 6 }}>
                        {principalOptions.map((o) => (
                          <label key={o.principal} className="row" style={{ gap: 8 }}>
                            <input
                              type="checkbox"
                              disabled={visibilityMode === 'public'}
                              checked={visibilityMode !== 'public' && visibilityPrincipals.includes(o.principal)}
                              onChange={(e) => {
                                if (visibilityMode === 'public') return
                                const checked = e.target.checked
                                setVisibilityPrincipals((prev) => {
                                  if (checked) return [...new Set([...prev, o.principal])]
                                  return prev.filter((x) => x !== o.principal)
                                })
                              }}
                            />
                            <Avatar url={o.avatar_url} label={o.display_name} />
                            <div style={{ fontSize: 13 }}>
                              <div style={{ fontWeight: 700 }}>{o.display_name}</div>
                              <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                                <code>{o.principal}</code>
                              </div>
                            </div>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="row-between" style={{ marginTop: 12 }}>
              <div className="muted" style={{ fontSize: 12 }}>
                提示：若你发送 allowlist 且不包含 <code>admin</code>，在非 view=all 下你将看不到这条消息。
              </div>
              <button
                className="btn btn-primary"
                type="button"
                disabled={
                  sending ||
                  !text.trim() ||
                  (visibilityMode !== 'public' && visibilityPrincipals.length === 0)
                }
                onClick={async () => {
                  if (!text.trim()) return
                  if (visibilityMode !== 'public' && visibilityPrincipals.length === 0) return
                  try {
                    setSending(true)
                    setError(null)
                    await sendMessage(projectId, {
                      content: { type: 'text', text: text.trim() },
                      visibility: effectiveVisibility(),
                    })
                    setText('')
                  } catch (err) {
                    setError(formatApiError(err))
                  } finally {
                    setSending(false)
                  }
                }}
              >
                {sending ? 'Sending…' : 'Send'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
