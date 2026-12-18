import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bell, CheckCheck } from 'lucide-react'
import api from '../services/api'
import '../components/notifications.css'

export default function NotificationsPage() {
  const [filter, setFilter] = useState('all'); const [rows, setRows] = useState([]); const [unreadCount, setUnreadCount] = useState(0); const [error, setError] = useState(''); const navigate = useNavigate()
  const load = useCallback(async () => { try { const { data } = await api.get('/notifications', { params: { limit: 100, ...(filter === 'unread' ? { unread: true } : {}) } }); setRows(data.notifications || []); setUnreadCount(data.unreadCount || 0); setError('') } catch (e) { setError(e.userMessage || 'Could not load notifications.') } }, [filter])
  useEffect(() => { load() }, [load])
  const markAll = async () => { try { await api.patch('/notifications/read-all'); setUnreadCount(0); await load() } catch (e) { setError(e.userMessage || 'Could not mark notifications read.') } }
  const open = async (row) => { if (!row.readAt) try { await api.patch(`/notifications/${row._id}/read`) } catch {} navigate(row.link || '/notifications') }
  return <main className="notifications-page"><header><Link to="/">AirCare Dispatch</Link><h1>Notifications</h1><p>Updates about transfer coordination for your account.</p></header><nav aria-label="Notification filters"><button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All</button><button className={filter === 'unread' ? 'active' : ''} onClick={() => setFilter('unread')}>Unread{unreadCount ? ` (${unreadCount})` : ''}</button><button className="mark-all-read" onClick={markAll} disabled={!unreadCount}><CheckCheck size={16}/>Mark all read</button></nav>{error && <p role="alert">{error}</p>}{rows.length ? <ol className="notifications-full-list">{rows.map((row) => <li key={row._id} className={row.readAt ? '' : 'unread'}><button type="button" onClick={() => open(row)}><span className="notification-page-icon"><Bell size={17}/></span><span className="notification-page-copy"><b>{row.title}</b><span>{row.body}</span><small>{row.bookingRef && `Request ${row.bookingRef} · `}{new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(row.createdAt))}</small></span></button></li>)}</ol> : !error && <p className="notification-empty-large">No notifications to show.</p>}</main>
}
