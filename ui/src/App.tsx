import { Link, Route, Routes, useLocation, useMatch } from 'react-router-dom'
import ProjectChatPage from './pages/ProjectChatPage'
import ProjectCreatePage from './pages/ProjectCreatePage'
import ProjectDetailPage from './pages/ProjectDetailPage'
import ProjectsListPage from './pages/ProjectsListPage'

function Breadcrumbs() {
  const location = useLocation()
  const match = useMatch('/projects/:projectId/*')
  const projectId = match?.params.projectId

  const items: Array<{ to: string; label: string }> = [{ to: '/', label: 'Projects' }]
  if (projectId) {
    items.push({ to: `/projects/${projectId}`, label: projectId.slice(0, 8) })
  }
  if (location.pathname.endsWith('/chat') && projectId) {
    items.push({ to: `/projects/${projectId}/chat`, label: 'Chat' })
  }

  return (
    <div className="row" style={{ gap: 8 }}>
      {items.map((it, idx) => (
        <span key={it.to} className="row" style={{ gap: 8 }}>
          {idx > 0 ? <span className="muted">/</span> : null}
          <Link to={it.to} style={{ fontSize: 13 }}>
            {it.label}
          </Link>
        </span>
      ))}
    </div>
  )
}

function TopBar() {
  return (
    <div style={{ borderBottom: '1px solid var(--border)', background: 'var(--panel)' }}>
      <div className="container row-between">
        <div className="row" style={{ gap: 14 }}>
          <Link to="/" style={{ fontWeight: 700, letterSpacing: 0.2 }}>
            ai-chats
          </Link>
          <span className="pill">admin UI</span>
        </div>
        <Breadcrumbs />
      </div>
    </div>
  )
}

export default function App() {
  return (
    <>
      <TopBar />
      <div className="container" style={{ paddingTop: 18 }}>
        <Routes>
          <Route path="/" element={<ProjectsListPage />} />
          <Route path="/projects/new" element={<ProjectCreatePage />} />
          <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
          <Route path="/projects/:projectId/chat" element={<ProjectChatPage />} />
          <Route path="*" element={<div className="muted">Not found.</div>} />
        </Routes>
      </div>
    </>
  )
}
