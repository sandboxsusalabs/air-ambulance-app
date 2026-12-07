import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, RefreshCw } from 'lucide-react'
import api from '../services/api'
import useDispatchSocket from '../hooks/useDispatchSocket'
import './tracking.css'

const chipClass = (status = 'searching') => `tracking-list-chip chip-${status.replaceAll(' ', '-')}`

export default function MyBookingsPage() {
  const [bookings, setBookings] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { const { data } = await api.get('/bookings/mine'); setBookings(data.bookings || []); setError('') }
    catch (requestError) { setError(requestError.response?.data?.message || requestError.userMessage || 'Could not load your bookings.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { load(); const interval = window.setInterval(load, 10000); return () => window.clearInterval(interval) }, [load])
  const onBookingUpdated = useCallback((event) => { const updated = event.booking; if (!updated?._id) return; setBookings((current) => current.map((booking) => String(booking._id) === String(updated._id) ? { ...booking, ...updated } : booking)) }, [])
  const onDutyUpdated = useCallback((event) => { if (event.bookingId) load() }, [load])
  const handlers = useMemo(() => ({ 'booking:updated': onBookingUpdated, 'duty:updated': onDutyUpdated }), [onBookingUpdated, onDutyUpdated])
  useDispatchSocket(handlers)
  return <main className="my-bookings-page"><header className="my-bookings-header"><Link to="/" className="tracking-back"><ArrowLeft size={17} />Journey planner</Link><span className="tracking-brand"><span className="tracking-brand-mark">✚</span><b>AirAmbulance</b></span><button type="button" onClick={load} aria-label="Refresh bookings"><RefreshCw size={16} />Refresh</button></header><section className="my-bookings-main"><p className="tracking-eyebrow">RIDER ACCOUNT</p><h1>My bookings</h1><p className="my-bookings-subtitle">Open a transfer to see its live status and assigned crew.</p>{error && <p className="my-bookings-error" role="alert">{error}</p>}{loading ? <div className="my-bookings-loading">Loading bookings…</div> : bookings.length ? <div className="my-booking-list">{bookings.map((booking) => { const status = booking.overallStatus || booking.status || 'searching'; return <Link className="my-booking-row" key={booking._id} to={`/track/${booking._id}`} state={{ viewSummary: status === 'completed' }}><span className="my-booking-symbol">{booking.mode === 'air' ? '✈' : '✚'}</span><span className="my-booking-main"><small>{booking.reference} · {new Date(booking.createdAt).toLocaleString()}</small><b>{booking.hospital?.name || booking.hospitalSnapshot?.name || 'Transfer destination'}</b><span>{booking.mode === 'air' ? 'Air ambulance transfer' : 'Ground ambulance transfer'}</span></span><span className={chipClass(status)}>{status}</span><ArrowRight size={17} /></Link> })}</div> : <div className="my-bookings-empty"><span>✚</span><b>No bookings yet</b><p>Your confirmed dispatch requests will appear here.</p><Link to="/">Plan a journey</Link></div>}</section></main>
}
