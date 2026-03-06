import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatApiError, listProjects } from '../api/client'
import type { ProjectSummary } from '../api/types'

export default function ProjectsListPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let canceled = false
    async function run() {
      try {
        setLoading(true)
        setError(null)
        const rows = await listProjects()
        if (!canceled) setProjects(rows)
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
  }, [])

  const sorted = useMemo(() => {
    return [...projects].sort((a, b) => b.created_at.localeCompare(a.created_at))
  }, [projects])

  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="row-between">
        <div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>Projects</div>
          <div className="muted" style={{ fontSize: 13 }}>
            UI 固定使用 URL 参数 <code>?principal=admin</code>
          </div>
        </div>
        <Link className="btn btn-primary" to="/projects/new">
          + New project
        </Link>
      </div>

      {loading ? <div className="muted">Loading…</div> : null}
      {error ? (
        <div className="card">
          <div className="card-body">
            <div style={{ fontWeight: 700, color: 'var(--danger)' }}>Failed to load</div>
            <div className="muted" style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>
              {error}
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid grid-2">
        {sorted.map((p) => (
          <Link key={p.id} to={`/projects/${p.id}`} className="card" style={{ display: 'block' }}>
            <div className="card-body">
              <div className="row-between">
                <div style={{ fontWeight: 700, fontSize: 16 }}>{p.name}</div>
                <span className="pill">{p.id.slice(0, 8)}</span>
              </div>
              <div
                className="muted"
                style={{
                  marginTop: 8,
                  fontSize: 13,
                  whiteSpace: 'pre-wrap',
                  overflow: 'hidden',
                  display: '-webkit-box',
                  WebkitBoxOrient: 'vertical',
                  WebkitLineClamp: 4,
                  maxHeight: 88,
                }}
              >
                {p.description || '—'}
              </div>
              <div className="divider" />
              <div className="muted" style={{ fontSize: 12 }}>
                Created: {new Date(p.created_at).toLocaleString()}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}
