import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../services/api'
import './adminConsole.css'
export default function AdminTrackingLinks() {
  const [rows, setRows] = useState([]), [status, setStatus] = useState('active'), [error, setError] = useState('')
  const load = async () => { try { const { data } = await api.get('/admin/tracking-links', { params: { status } }); setRows(data.links || []); setError('') } catch (e) { setError(e.userMessage || 'Could not load tracking links.') } }
  useEffect(() => { const run = async () => load(); run() }, [status])
  const revoke = async (id) => { const reason = window.prompt('Reason for revoking this link'); if (!reason?.trim()) return; try { await api.post(`/admin/tracking-links/${id}/revoke`, { reason }); await load() } catch (e) { setError(e.userMessage || 'Could not revoke link.') } }
  return <main className="admin-console"><Link to="/admin/console">← Admin Console</Link><h1>Tracking links</h1><select value={status} onChange={e => setStatus(e.target.value)}><option value="active">Active</option><option value="expired">Expired</option><option value="revoked">Revoked</option></select>{error && <p role="alert">{error}</p>}<div className="console-table-wrap"><table className="console-table"><thead><tr><th>Booking</th><th>Prefix</th><th>Status</th><th>Expiry</th><th>Accesses</th><th>Last access</th><th>Feed</th><th /></tr></thead><tbody>{rows.map(r => <tr key={r._id}><td>{r.booking}</td><td>{r.tokenPrefix}</td><td>{r.status}</td><td>{new Date(r.expiresAt).toLocaleString()}</td><td>{r.accessCount}</td><td>{r.lastAccessedAt ? new Date(r.lastAccessedAt).toLocaleString() : '—'}</td><td>{r.positionFreshness}</td><td>{r.status === 'active' && <button className="danger" onClick={() => revoke(r._id)}>Revoke</button>}</td></tr>)}</tbody></table></div></main>
}
