import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, Check, Volume2, VolumeX, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import api from '../services/api'
import useDispatchSocket from '../hooks/useDispatchSocket'
import './notifications.css'

const bellOnly = new Set(['driver_assigned', 'en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'air_duty_accepted', 'crew_briefed', 'departed', 'in_flight', 'landed', 'leg3_assigned', 'leg3_en_route', 'leg3_arrived', 'journey_completed', 'booking_cancelled', 'duty_unassigned', 'quote_requested', 'referral_sent', 'referral_accepted', 'referral_declined', 'referral_more_info', 'referral_cancelled', 'pickup_change_pending', 'pickup_change_applied', 'pickup_change_rejected', 'feasibility_not_cleared'])
const relativeDate = (value) => {
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime())
  const minutes = Math.floor(elapsed / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' }).format(new Date(value))
}

function softChime() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext
    if (!AudioContextClass) return
    const context = new AudioContextClass(); const oscillator = context.createOscillator(); const gain = context.createGain()
    oscillator.type = 'sine'; oscillator.frequency.value = 660; gain.gain.setValueAtTime(0.0001, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.035, context.currentTime + 0.025); gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.18)
    oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.19); oscillator.onended = () => context.close().catch(() => {})
  } catch { /* Audio is optional and may be blocked by browser policy. */ }
}

export default function NotificationBell() {
  const navigate = useNavigate(); const [rows, setRows] = useState([]); const [unreadCount, setUnreadCount] = useState(0); const [open, setOpen] = useState(false); const [toast, setToast] = useState(null); const [muted, setMuted] = useState(() => window.localStorage.getItem('notifications_muted') === 'true'); const toastTimer = useRef(null); const baseTitle = useRef(document.title)
  const load = useCallback(async () => { try { const { data } = await api.get('/notifications', { params: { limit: 10 } }); setRows(data.notifications || []); setUnreadCount(data.unreadCount || 0) } catch { /* Existing pages remain usable if the notification API is unavailable. */ } }, [])
  useEffect(() => { load(); const timer = window.setInterval(load, 15000); return () => { window.clearInterval(timer); window.clearTimeout(toastTimer.current); document.title = baseTitle.current } }, [load])
  const onNew = useCallback((row) => {
    if (!row?._id) return
    setRows((current) => [row, ...current.filter((item) => item._id !== row._id)].slice(0, 10))
    setUnreadCount((current) => current + (row.readAt ? 0 : 1))
    if (document.visibilityState === 'hidden') document.title = `(${unreadCount + 1}) New update`
    if (!muted) { softChime(); if (window.matchMedia?.('(pointer: coarse)').matches) navigator.vibrate?.(80) }
    if (!bellOnly.has(row.eventKey)) { setToast(row); window.clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToast(null), 5500) }
  }, [muted, unreadCount])
  useDispatchSocket({ 'notification:new': onNew })
  useEffect(() => {
    const visibility = () => { if (document.visibilityState === 'visible') { document.title = baseTitle.current; load() } else if (unreadCount) document.title = `(${unreadCount}) New update` }
    document.addEventListener('visibilitychange', visibility)
    return () => document.removeEventListener('visibilitychange', visibility)
  }, [load, unreadCount])
  const markAll = async () => { try { await api.patch('/notifications/read-all'); setRows((current) => current.map((row) => ({ ...row, readAt: row.readAt || new Date().toISOString() }))); setUnreadCount(0) } catch {} }
  const openNotification = async (row) => { if (!row.readAt) { try { await api.patch(`/notifications/${row._id}/read`); setUnreadCount((value) => Math.max(0, value - 1)) } catch {} } setOpen(false); navigate(row.link || '/notifications') }
  const toggleMute = () => setMuted((value) => { const next = !value; window.localStorage.setItem('notifications_muted', String(next)); return next })
  return <div className="notification-bell-wrap">
    <button className="notification-bell-button" type="button" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`} aria-expanded={open} aria-controls="notification-bell-menu" onClick={() => setOpen((value) => !value)}><Bell size={18}/>{unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>}</button>
    {open && <section className="notification-bell-menu" id="notification-bell-menu" aria-label="Recent notifications"><header><b>Notifications</b><button type="button" onClick={markAll} disabled={!unreadCount}><Check size={14}/>Mark all read</button></header><div className="notification-bell-list">{rows.length ? rows.map((row) => <button className={`notification-bell-row ${row.readAt ? '' : 'unread'}`} type="button" key={row._id} onClick={() => openNotification(row)}><b>{row.title}</b><span>{row.body}</span><time dateTime={row.createdAt}>{relativeDate(row.createdAt)}</time></button>) : <p className="notification-empty">No notifications yet.</p>}</div><footer><button type="button" title={muted ? 'Unmute notification sounds' : 'Mute notification sounds'} onClick={toggleMute}>{muted ? <VolumeX size={15}/> : <Volume2 size={15}/>} {muted ? 'Muted' : 'Sound on'}</button><Link to="/notifications" onClick={() => setOpen(false)}>View all</Link></footer></section>}
    {toast && <div className="notification-toast" role="status" aria-live="polite"><div><b>New update: {toast.title}</b><span>{toast.body}</span></div><button type="button" onClick={() => { setToast(null); navigate(toast.link || '/notifications') }}>Open</button><button className="notification-toast-close" aria-label="Dismiss notification" type="button" onClick={() => setToast(null)}><X size={15}/></button></div>}
  </div>
}
