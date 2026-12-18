import { useEffect, useState } from 'react'
import { BellRing } from 'lucide-react'
import api from '../services/api'
import './notifications.css'

export default function JourneyUpdates({ bookingId, admin = false }) {
  const [rows, setRows] = useState([]); const [error, setError] = useState(false)
  useEffect(() => { let alive = true; api.get(`/notifications/booking/${bookingId}`).then(({ data }) => { if (alive) setRows(data.notifications || []) }).catch(() => { if (alive) setError(true) }); return () => { alive = false } }, [bookingId, admin])
  return <section className="journey-updates" aria-label="Journey updates"><h2><BellRing size={17}/>Journey updates</h2>{error ? <p>Journey updates are temporarily unavailable.</p> : rows.length ? <ol>{rows.map((row) => <li key={row._id}><span aria-hidden="true"/><div><b>{row.title}</b><p>{row.body}</p><time dateTime={row.createdAt}>{new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(row.createdAt))}</time></div></li>)}</ol> : <p>Updates will appear here as coordination progresses.</p>}</section>
}
