import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import api from '../services/api'
import '../components/consent.css'
export default function PublicNoticePage() {
  const { type } = useParams(); const [notice, setNotice] = useState(null); const [error, setError] = useState('')
  useEffect(() => { let active = true; api.get('/notices/active').then(({ data }) => { if (active) setNotice((data.notices || []).find((item) => item.type === type) || null) }).catch((e) => { if (active) setError(e.userMessage || 'Could not load this notice.') }); return () => { active = false } }, [type])
  return <main className="public-notice-page"><Link to="/">← Journey planner</Link>{notice ? <>{(notice.title.startsWith('Draft') || notice.body?.includes('Draft, pending legal review')) && <p className="notice-draft">Draft, pending legal review</p>}<h1>{notice.title}</h1><p>Version {notice.version} · Effective {notice.effectiveFrom ? new Date(notice.effectiveFrom).toLocaleDateString() : 'date pending'}</p>{String(notice.body || '').split(/\n{2,}/).map((part, index) => <p key={index}>{part}</p>)}</> : <><h1>{type === 'privacy' ? 'Privacy notice' : type === 'terms' ? 'Terms of service' : 'Service disclaimer'}</h1><p role={error ? 'alert' : 'status'}>{error || 'No active notice is available yet.'}</p></>}</main>
}
