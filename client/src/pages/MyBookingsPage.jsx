import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import NotificationBell from '../components/NotificationBell'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, RefreshCw, Volume2, VolumeX } from 'lucide-react'
import api from '../services/api'
import useDispatchSocket from '../hooks/useDispatchSocket'
import ScheduledBookingCard from '../components/ScheduledBookingCard'
import RiderQuotesList from '../components/RiderQuotesList'
import ConsentRecordLine from '../components/ConsentRecordLine'
import useQuoteAlertEffects from '../hooks/useQuoteAlertEffects'
import { quoteAlertPollIntervalMs } from '../config/quoteAlerts'
import './tracking.css'

const chipClass = (status = 'searching') => `tracking-list-chip chip-${status.replaceAll(' ', '-')}`
const demoProgress = (status = '') => ({ searching: 8, 'driver assigned': 18, 'picked up': 38, 'in flight': 66, arrived: 88 })[status] || 0

export default function MyBookingsPage() {
  const navigate = useNavigate()
  const [bookings, setBookings] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('upcoming')
  const [dispatchLeadMinutes, setDispatchLeadMinutes] = useState(60)
  const [scheduleToolsEnabled, setScheduleToolsEnabled] = useState(false)
  const [quoteSummary, setQuoteSummary] = useState({ unreadQuotes: 0, total: 0 })
  const [quoteToast, setQuoteToast] = useState(null)
  const quoteToastTimer = useRef(null)
  const { muted: quoteAlertsMuted, setMuted: setQuoteAlertsMuted, notify: notifyQuoteAlert } = useQuoteAlertEffects(quoteSummary.total)
  const load = useCallback(async () => {
    try { const { data } = await api.get('/bookings/mine'); setBookings(data.bookings || []); setDispatchLeadMinutes(data.dispatchLeadMinutes || 60); setScheduleToolsEnabled(Boolean(data.scheduleToolsEnabled)); setError('') }
    catch (requestError) { setError(requestError.response?.data?.message || requestError.userMessage || 'Could not load your bookings.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { load(); const interval = window.setInterval(load, 10000); return () => window.clearInterval(interval) }, [load])
  const refreshQuoteSummary = useCallback(async () => { try { const { data } = await api.get('/quotes/summary'); setQuoteSummary({ unreadQuotes: Number(data.unreadQuotes) || 0, total: Number(data.total) || 0 }) } catch { /* REST polling retries if the service is temporarily unavailable. */ } }, [])
  useEffect(() => { refreshQuoteSummary(); const timer = window.setInterval(refreshQuoteSummary, quoteAlertPollIntervalMs); return () => { window.clearInterval(timer); window.clearTimeout(quoteToastTimer.current) } }, [refreshQuoteSummary])
  const onBookingUpdated = useCallback((event) => { const updated = event.booking; if (!updated?._id) return; setBookings((current) => current.map((booking) => String(booking._id) === String(updated._id) ? { ...booking, ...updated } : booking)) }, [])
  const onDutyUpdated = useCallback((event) => { if (event.bookingId) load() }, [load])
  const onQuoteUpdated = useCallback((event) => {
    refreshQuoteSummary()
    window.dispatchEvent(new window.Event('quotes:refresh'))
    if (event?.actorRole !== 'operator' || !['quoted', 'revised'].includes(event.activity)) return
    const quote = event.quote || {}
    const departure = quote.mission?.airports?.departure?.name?.split(' (')[0] || 'Departure'
    const arrival = quote.mission?.airports?.arrival?.name?.split(' (')[0] || quote.mission?.hospitalSnapshot?.name || 'Destination'
    const message = `${event.activity === 'revised' ? 'Quote revised' : 'Quote ready'}: ${departure} to ${arrival}`
    setQuoteToast({ quoteId: event.quoteId, message })
    window.clearTimeout(quoteToastTimer.current)
    quoteToastTimer.current = window.setTimeout(() => setQuoteToast(null), 9000)
    notifyQuoteAlert(event.activity === 'revised' ? 'Quote revised' : 'Quote ready', `${departure} to ${arrival}`)
  }, [notifyQuoteAlert, refreshQuoteSummary])
  const handlers = useMemo(() => ({ 'booking:updated': onBookingUpdated, 'duty:updated': onDutyUpdated, 'quote:updated': onQuoteUpdated }), [onBookingUpdated, onDutyUpdated, onQuoteUpdated])
  useDispatchSocket(handlers)
  const upcoming = bookings.filter((booking) => booking.type === 'scheduled' && booking.overallStatus === 'scheduled').sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor))
  const others = bookings.filter((booking) => !upcoming.includes(booking))
  const shown = tab === 'upcoming' ? upcoming : others
  return <main className="my-bookings-page"><header className="my-bookings-header"><Link to="/" className="tracking-back"><ArrowLeft size={17} />Journey planner</Link><span className="tracking-brand"><span className="tracking-brand-mark">✚</span><b>AirAmbulance</b></span><NotificationBell /><button type="button" onClick={() => setQuoteAlertsMuted((value) => !value)} aria-label={quoteAlertsMuted ? 'Unmute quote alerts' : 'Mute quote alerts'} title={quoteAlertsMuted ? 'Unmute quote alerts' : 'Mute quote alerts'}>{quoteAlertsMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button><button type="button" onClick={load} aria-label="Refresh bookings"><RefreshCw size={16} />Refresh</button></header><section className="my-bookings-main"><p className="tracking-eyebrow">RIDER ACCOUNT</p><h1>My bookings</h1><Link to="/privacy-center">Privacy center: Your data and requests</Link><p className="my-bookings-subtitle">Open a transfer to see its live status and assigned crew.</p><nav className="booking-tabs" aria-label="Booking groups"><button type="button" className={tab === 'upcoming' ? 'active' : ''} onClick={() => setTab('upcoming')}>Upcoming <span>{upcoming.length}</span></button><button type="button" className={tab === 'active' ? 'active' : ''} onClick={() => setTab('active')}>Active / Past</button><button type="button" className={tab === 'quotes' ? 'active' : ''} onClick={() => setTab('quotes')}>Quotes{quoteSummary.unreadQuotes > 0 && <span className="rider-quote-count">{quoteSummary.unreadQuotes > 99 ? '99+' : quoteSummary.unreadQuotes}</span>}</button></nav>{tab === 'quotes' ? <RiderQuotesList /> : <>{error && <p className="my-bookings-error" role="alert">{error}</p>}{loading ? <div className="my-bookings-loading">Loading bookings…</div> : shown.length ? <div className="my-booking-list">{shown.map((booking) => { const status = booking.overallStatus || booking.status || 'searching'; const progress = demoProgress(status); if (status === 'scheduled') return <div className="scheduled-booking-row" key={`${booking._id}-${booking.scheduledFor}`}><ScheduledBookingCard booking={booking} leadMinutes={dispatchLeadMinutes} toolsEnabled={scheduleToolsEnabled} onChanged={load} /><ConsentRecordLine bookingId={booking._id} /></div>; return <Link className="my-booking-row" key={booking._id} to={`/track/${booking._id}`} state={{ viewSummary: status === 'completed' }}><span className="my-booking-symbol">{booking.mode === 'air' ? '✈' : '✚'}</span><span className="my-booking-main"><small>{booking.reference} · {new Date(booking.createdAt).toLocaleString()}</small><b>{booking.hospital?.name || booking.hospitalSnapshot?.name || 'Transfer destination'}</b><span>{booking.mode === 'air' ? 'Air ambulance transfer' : 'Ground ambulance transfer'}</span><ConsentRecordLine bookingId={booking._id} /></span><span className={`${chipClass(status)} ${status === 'completed' ? 'scheduled-completed-chip' : ''}`}>{status === 'completed' ? 'Completed' : status}{progress > 0 && !['completed', 'cancelled'].includes(status) && <small className="demo-list-progress">DEMO {progress}%</small>}</span><ArrowRight size={17} /></Link> })}</div> : <div className="my-bookings-empty"><span>✚</span><b>{tab === 'upcoming' ? 'No upcoming bookings' : 'No active or past bookings'}</b><p>{tab === 'upcoming' ? 'Scheduled journeys will appear here.' : 'Your confirmed dispatch requests will appear here.'}</p><Link to="/">Plan a journey</Link></div>}</>}</section>{quoteToast && <aside className="quote-alert-toast rider-quote-alert-toast" role="status"><span>{quoteToast.message}</span><button type="button" onClick={() => { navigate(`/quote/${quoteToast.quoteId}`); setQuoteToast(null) }}>Open quote</button><button type="button" aria-label="Dismiss quote alert" onClick={() => setQuoteToast(null)}>?</button></aside>}</main>
}
