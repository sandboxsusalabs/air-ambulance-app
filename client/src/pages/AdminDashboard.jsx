import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, RefreshCw } from 'lucide-react'
import { useMap } from 'react-map-gl/maplibre'
import { Link } from 'react-router-dom'
import api from '../services/api'
import AppMap from '../components/AppMap'
import ErrorBoundary from '../components/ErrorBoundary'
import DemoEtaCard from '../components/dispatch/DemoEtaCard'
import DemoVehicleLayer from '../components/dispatch/DemoVehicleLayer'
import AdminQuotesList from '../components/AdminQuotesList'
import PickupChangeModal from '../components/PickupChangeModal'
import PickupEtaCard from '../components/PickupEtaCard'
import useDispatchSocket from '../hooks/useDispatchSocket'
import NotificationBell from '../components/NotificationBell'
import JourneyUpdates from '../components/JourneyUpdates'
import './adminDashboard.css'

function FitActiveBookings({ bookings }) {
  const { current: ref } = useMap()
  useEffect(() => {
    const map = ref?.getMap?.() || ref
    const points = bookings.flatMap((booking) => [booking?.patient, booking?.hospitalSnapshot]).filter((point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lng))
    if (!map || !points.length) return
    const lngs = points.map((point) => point.lng); const lats = points.map((point) => point.lat)
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: { top: 60, bottom: 60, left: 60, right: 60 }, maxZoom: 6, duration: 450 })
  }, [ref, bookings])
  return null
}

const activeStatuses = new Set(['searching', 'driver assigned', 'picked up', 'in flight', 'arrived'])
function demoLegFor(booking) {
  const pickup = booking?.patient && Number.isFinite(booking.patient.lat) && Number.isFinite(booking.patient.lng) ? { name: booking.patient.name || 'Patient pickup', lat: booking.patient.lat, lng: booking.patient.lng } : null
  const dest = booking?.hospitalSnapshot
  const drop = dest && Number.isFinite(dest.lat) && Number.isFinite(dest.lng) ? { name: dest.name || booking.hospital?.name || 'Hospital', lat: dest.lat, lng: dest.lng } : null
  if (!pickup || !drop) return null
  const status = booking.overallStatus || booking.status
  const movementStatus = status === 'in flight' ? 'in_transit' : status === 'picked up' ? 'patient_onboard' : status === 'arrived' ? 'completed' : 'en_route_to_pickup'
  const type = status === 'in flight' ? 'air' : 'ground'
  return { _id: `admin-demo-${booking._id}`, bookingId: booking._id, legIndex: 1, type, pickup, drop, status: movementStatus, timeline: [{ status: movementStatus === 'completed' ? 'completed' : movementStatus, at: booking.updatedAt || booking.createdAt }] }
}

export default function AdminDashboard() {
  const [bookings, setBookings] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [dispatchLeadMinutes, setDispatchLeadMinutes] = useState(60)
  const [pickupEditor, setPickupEditor] = useState(null)
  const [etaBookingId, setEtaBookingId] = useState('')
  const [updatesBookingId, setUpdatesBookingId] = useState('')
  const load = useCallback(async () => {
    try { const { data } = await api.get('/bookings', { params: { limit: 100 } }); setBookings(data.bookings || []); setDispatchLeadMinutes(data.dispatchLeadMinutes || 60); setError('') }
    catch (requestError) { setError(requestError.response?.data?.message || requestError.userMessage || 'Could not load active journeys.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { load(); const timer = window.setInterval(load, 10000); return () => window.clearInterval(timer) }, [load])
  const handlers = useMemo(() => ({ 'booking:updated': load }), [load])
  useDispatchSocket(handlers)
  const active = bookings.filter((booking) => activeStatuses.has(booking?.overallStatus || booking?.status))
  const scheduled = bookings.filter((booking) => booking?.type === 'scheduled' && booking?.overallStatus === 'scheduled').sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor))
  const pinLegs = active.map((booking) => ({ booking, leg: demoLegFor(booking) })).filter((item) => item.leg)
  const primary = pinLegs[0]
  return <main className="admin-demo-page"><header className="admin-demo-header"><span><Activity size={18} />AIRCARE DISPATCH</span><b>DEMO LIVE JOURNEYS</b><NotificationBell /><Link to="/admin/console" style={{ padding: '8px 10px', border: '1px solid #dfe8ed', borderRadius: 9, color: '#54758a', fontSize: 11, fontWeight: 700 }}>Console</Link><Link to="/admin/referrals" style={{ padding: '8px 10px', border: '1px solid #dfe8ed', borderRadius: 9, color: '#54758a', fontSize: 11, fontWeight: 700 }}>Referrals</Link><Link to="/admin/hospitals" style={{ padding: '8px 10px', border: '1px solid #dfe8ed', borderRadius: 9, color: '#54758a', fontSize: 11, fontWeight: 700 }}>Hospitals</Link><Link to="/admin/pricing" style={{ padding: '8px 10px', border: '1px solid #dfe8ed', borderRadius: 9, color: '#54758a', fontSize: 11, fontWeight: 700 }}>Pricing</Link><button type="button" onClick={load} aria-label="Refresh journeys"><RefreshCw size={15} />Refresh</button></header>
    <div className="admin-demo-layout"><section className="admin-demo-map" aria-label="Map of demo active journeys"><AppMap initialViewState={{ longitude: 78.9629, latitude: 22.5937, zoom: 4.5 }}>
      <FitActiveBookings bookings={active} />
      {pinLegs.map(({ booking, leg }) => <ErrorBoundary compact key={booking._id}><DemoVehicleLayer leg={leg} follow={false} fitRoute={false} /></ErrorBoundary>)}
    </AppMap><div className="admin-demo-map-note">Demo pins are simulated from the active booking stage and timestamp.</div></section>
    <aside className="admin-demo-panel"><p>OPERATIONS OVERVIEW</p><h1>Active journeys</h1><span>{active.length} active demo journey{active.length === 1 ? '' : 's'}</span>{error && <div role="alert">{error}</div>}{loading && <small>Loading journeys…</small>}{primary && <DemoEtaCard leg={primary.leg} />}
      <h2 className="admin-scheduled-title">Scheduled bookings</h2><div className="admin-demo-list admin-scheduled-list">{scheduled.map((booking) => <article key={booking._id}><small>{booking.reference || String(booking._id).slice(-8)}</small>{booking.missionType && <small className="mission-type-chip">{booking.missionType.replaceAll('_', ' ')}</small>}<b>{booking.hospitalSnapshot?.name || booking.hospital?.name || 'Hospital destination'}</b><span>Pickup {new Date(booking.scheduledFor).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span><span>Dispatch starts {new Date(new Date(booking.scheduledFor).getTime() - dispatchLeadMinutes * 60000).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span><button type="button" onClick={() => setPickupEditor({ bookingId: booking._id, pickup: { lat: booking.patient?.lat, lng: booking.patient?.lng, name: booking.patient?.pickupAddress || "Patient location", note: booking.patient?.pickupNote || "" } })}>Change pickup</button></article>)}{!loading && !scheduled.length && <p>No scheduled bookings.</p>}</div><div className="admin-demo-list">{pinLegs.map(({ booking, leg }) => <article key={booking._id}><small>{booking.reference || String(booking._id).slice(-8)}</small>{booking.missionType && <small className="mission-type-chip">{booking.missionType.replaceAll('_', ' ')}</small>}<b>{booking.hospitalSnapshot?.name || booking.hospital?.name || 'Hospital destination'}</b><span>{booking.overallStatus || booking.status}</span>{booking.mode === 'air' && <button type="button" onClick={() => setEtaBookingId(booking._id)}>Full ETA breakdown</button>}<button type="button" onClick={() => setUpdatesBookingId(updatesBookingId === booking._id ? "" : booking._id)}>Journey updates</button><button type="button" onClick={() => setPickupEditor({ bookingId: booking._id, pickup: { lat: booking.patient?.lat, lng: booking.patient?.lng, name: booking.patient?.pickupAddress || "Patient location", note: booking.patient?.pickupNote || "" } })}>Change pickup</button><DemoEtaCard leg={leg} compact /></article>)}{!loading && !pinLegs.length && <p>No active journeys to display.</p>}</div>
    </aside></div>
    {updatesBookingId && <section className="admin-eta-panel"><button type="button" onClick={() => setUpdatesBookingId("")}>Close journey updates</button><JourneyUpdates bookingId={updatesBookingId} admin /></section>}{etaBookingId && <section className="admin-eta-panel"><button type="button" onClick={() => setEtaBookingId('')}>Close ETA</button><PickupEtaCard bookingId={etaBookingId} admin /></section>}<div className="admin-quotes-wrap"><AdminQuotesList /></div>{pickupEditor && <PickupChangeModal bookingId={pickupEditor.bookingId} pickup={pickupEditor.pickup} onClose={() => setPickupEditor(null)} onSubmitted={() => load()} />}
  </main>
}
