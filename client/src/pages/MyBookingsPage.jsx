import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, RefreshCw } from 'lucide-react'
import api from '../services/api'
import useDispatchSocket from '../hooks/useDispatchSocket'
import ScheduledBookingCard from '../components/ScheduledBookingCard'
import './tracking.css'

const chipClass = (status = 'searching') => `tracking-list-chip chip-${status.replaceAll(' ', '-')}`
const demoProgress = (status = '') => ({ searching: 8, 'driver assigned': 18, 'picked up': 38, 'in flight': 66, arrived: 88 })[status] || 0

export default function MyBookingsPage() {
  const [bookings, setBookings] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('upcoming')
  const [dispatchLeadMinutes, setDispatchLeadMinutes] = useState(60)
  const [scheduleToolsEnabled, setScheduleToolsEnabled] = useState(false)
  const load = useCallback(async () => {
    try { const { data } = await api.get('/bookings/mine'); setBookings(data.bookings || []); setDispatchLeadMinutes(data.dispatchLeadMinutes || 60); setScheduleToolsEnabled(Boolean(data.scheduleToolsEnabled)); setError('') }
    catch (requestError) { setError(requestError.response?.data?.message || requestError.userMessage || 'Could not load your bookings.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { load(); const interval = window.setInterval(load, 10000); return () => window.clearInterval(interval) }, [load])
  const onBookingUpdated = useCallback((event) => { const updated = event.booking; if (!updated?._id) return; setBookings((current) => current.map((booking) => String(booking._id) === String(updated._id) ? { ...booking, ...updated } : booking)) }, [])
  const onDutyUpdated = useCallback((event) => { if (event.bookingId) load() }, [load])
  const handlers = useMemo(() => ({ 'booking:updated': onBookingUpdated, 'duty:updated': onDutyUpdated }), [onBookingUpdated, onDutyUpdated])
  useDispatchSocket(handlers)
  const upcoming = bookings.filter((booking) => booking.type === 'scheduled' && booking.overallStatus === 'scheduled').sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor))
  const others = bookings.filter((booking) => !upcoming.includes(booking))
  const shown = tab === 'upcoming' ? upcoming : others
  return <main className="my-bookings-page"><header className="my-bookings-header"><Link to="/" className="tracking-back"><ArrowLeft size={17} />Journey planner</Link><span className="tracking-brand"><span className="tracking-brand-mark">✚</span><b>AirAmbulance</b></span><button type="button" onClick={load} aria-label="Refresh bookings"><RefreshCw size={16} />Refresh</button></header><section className="my-bookings-main"><p className="tracking-eyebrow">RIDER ACCOUNT</p><h1>My bookings</h1><p className="my-bookings-subtitle">Open a transfer to see its live status and assigned crew.</p><nav className="booking-tabs" aria-label="Booking groups"><button type="button" className={tab === 'upcoming' ? 'active' : ''} onClick={() => setTab('upcoming')}>Upcoming <span>{upcoming.length}</span></button><button type="button" className={tab === 'active' ? 'active' : ''} onClick={() => setTab('active')}>Active / Past</button></nav>{error && <p className="my-bookings-error" role="alert">{error}</p>}{loading ? <div className="my-bookings-loading">Loading bookings…</div> : shown.length ? <div className="my-booking-list">{shown.map((booking) => { const status = booking.overallStatus || booking.status || 'searching'; const progress = demoProgress(status); if (status === 'scheduled') return <ScheduledBookingCard key={`${booking._id}-${booking.scheduledFor}`} booking={booking} leadMinutes={dispatchLeadMinutes} toolsEnabled={scheduleToolsEnabled} onChanged={load} />; return <Link className="my-booking-row" key={booking._id} to={`/track/${booking._id}`} state={{ viewSummary: status === 'completed' }}><span className="my-booking-symbol">{booking.mode === 'air' ? '✈' : '✚'}</span><span className="my-booking-main"><small>{booking.reference} · {new Date(booking.createdAt).toLocaleString()}</small><b>{booking.hospital?.name || booking.hospitalSnapshot?.name || 'Transfer destination'}</b><span>{booking.mode === 'air' ? 'Air ambulance transfer' : 'Ground ambulance transfer'}</span></span><span className={`${chipClass(status)} ${status === 'completed' ? 'scheduled-completed-chip' : ''}`}>{status === 'completed' ? 'Completed' : status}{progress > 0 && !['completed', 'cancelled'].includes(status) && <small className="demo-list-progress">DEMO {progress}%</small>}</span><ArrowRight size={17} /></Link> })}</div> : <div className="my-bookings-empty"><span>✚</span><b>{tab === 'upcoming' ? 'No upcoming bookings' : 'No active or past bookings'}</b><p>{tab === 'upcoming' ? 'Scheduled journeys will appear here.' : 'Your confirmed dispatch requests will appear here.'}</p><Link to="/">Plan a journey</Link></div>}</section></main>
}
