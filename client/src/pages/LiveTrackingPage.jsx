import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Clock3, Copy, Phone, RefreshCw, Send, Star, X } from 'lucide-react'
import api from '../services/api'
import ConsentRecordLine from '../components/ConsentRecordLine'
import { getGroundRoute } from '../services/journeyService'
import { curvedFlightLine } from '../utils/geo'
import useDispatchSocket from '../hooks/useDispatchSocket'
import DispatchMap from '../components/dispatch/DispatchMap'
import DemoEtaCard from '../components/dispatch/DemoEtaCard'
import ScheduledBookingCard from '../components/ScheduledBookingCard'
import CompletionModal from '../components/CompletionModal'
import { Toast } from '../components/dispatch/DispatchUi'
import PickupChangeModal from '../components/PickupChangeModal'
import PickupEtaCard from '../components/PickupEtaCard'
import TrackingLinksPanel from '../components/TrackingLinksPanel'
import NotificationBell from '../components/NotificationBell'
import JourneyUpdates from '../components/JourneyUpdates'
import './tracking.css'
import './tracking-completion.css'
import './referrals.css'
import './feasibility.css'

function ReferralConfirmation({ referral, message, setMessage, onSend, sending }) {
  if (!referral) return null
  const label = ({ sent: 'Pending', accepted: 'Accepted', declined: 'Declined', more_info_requested: 'More information requested', expired: 'Response overdue', cancelled: 'Cancelled' })[referral.status] || 'Pending'
  const detail = referral.status === 'declined' ? `The hospital declined${referral.responseReason ? `: ${referral.responseReason}` : '.'} Your mission will continue.` : referral.status === 'expired' ? `The hospital has not responded within ${referral.responseTargetMinutes || 15} minutes. Your mission will continue; the dispatch team has been flagged.` : referral.responseReason || (referral.respondedAt ? `Updated ${new Date(referral.respondedAt).toLocaleString()}` : `Sent ${new Date(referral.createdAt).toLocaleString()}`)
  return <aside className={`tracking-referral-confirmation ${referral.status}`} aria-live="polite"><div><small>HOSPITAL CONFIRMATION</small><b>{label}</b><span>{detail}</span>{referral.status === 'more_info_requested' && <form onSubmit={onSend}><input value={message} maxLength="2000" onChange={(event) => setMessage(event.target.value)} placeholder="Reply to the hospital" aria-label="Reply to the hospital" /><button type="submit" disabled={sending || !message.trim()}><Send size={14} />Send</button></form>}</div><time>{referral.respondedAt ? new Date(referral.respondedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : referral.createdAt ? new Date(referral.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</time></aside>
}

const groundStatus = {
  pending: ['Finding ambulance', 0], offered: ['Finding ambulance', 0], unassigned: ['Ambulance unavailable', -1],
  accepted: ['Driver assigned', 1], en_route_to_pickup: ['On the way', 2], arrived_pickup: ['Arrived', 3],
  patient_onboard: ['Patient onboard', 4], in_transit: ['In transit', 5], completed: ['Completed', 6], cancelled: ['Cancelled', -1],
}
const airStatus = {
  pending: 'Operator confirming', offered: 'Operator confirming', unassigned: 'Operator unavailable', accepted: 'Aircraft assigned',
  en_route_to_pickup: 'Crew ready', arrived_pickup: 'Crew ready', patient_onboard: 'Crew ready', in_transit: 'In flight', completed: 'Landed', cancelled: 'Cancelled',
}
const sequence = ['Finding ambulance', 'Driver assigned', 'On the way', 'Arrived', 'Patient onboard', 'In transit', 'Completed']
const pretty = (value = '') => value.replaceAll('_', ' ')
const distanceKm = (a, b) => {
  if (![a?.lat, a?.lng, b?.lat, b?.lng].every(Number.isFinite)) return null
  const rad = (v) => v * Math.PI / 180
  const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}
const formatMoney = (value) => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`

const formatDuration = (minutes) => {
  if (!Number.isFinite(minutes) || minutes < 0) return '—'
  const rounded = Math.round(minutes)
  const hours = Math.floor(rounded / 60)
  const remainder = rounded % 60
  return hours ? `${hours} hr ${remainder} min` : `${remainder} min`
}
const localDateTime = (value) => {
  const date = value ? new Date(value) : null
  return date && Number.isFinite(date.getTime()) ? date.toLocaleString() : '—'
}

function JourneySummaryDetails({ booking, duties, completedAt, stars, setStars, comment, setComment, onSaveRating, ratingSaving, ratingSaved }) {
  const hospital = booking?.hospital?.name || booking?.hospitalSnapshot?.name || duties.find((duty) => duty?.legIndex === 3)?.drop?.name || 'Hospital'
  const pickup = duties.find((duty) => duty?.legIndex === 1)?.pickup?.name || booking?.patient?.name || 'Pickup'
  const totalDistance = duties.reduce((sum, duty) => sum + (Number.isFinite(Number(duty?.distanceKm)) ? Number(duty.distanceKm) : 0), 0)
  const createdAt = booking?.createdAt ? new Date(booking.createdAt).getTime() : NaN
  const doneAt = completedAt ? new Date(completedAt).getTime() : NaN
  const journeyMinutes = Number.isFinite(createdAt) && Number.isFinite(doneAt) ? Math.max(0, (doneAt - createdAt) / 60000) : NaN
  const orderedDuties = [...duties].filter(Boolean).sort((a, b) => (a.legIndex || 0) - (b.legIndex || 0))
  return <>
    <div className="completion-summary-route"><span>{pickup}</span><ArrowRight size={16} /><span>{hospital}</span></div>
    <div className="completion-summary-grid"><div className="completion-summary-metric"><small>Total distance</small><b>{totalDistance.toFixed(1)} km</b></div><div className="completion-summary-metric"><small>Total journey time</small><b>{formatDuration(journeyMinutes)}</b></div><div className="completion-summary-metric"><small>Total cost estimate</small><b>{formatMoney(booking?.totalCost)}</b></div></div>
    <div className="completion-legs" aria-label="Journey legs">{orderedDuties.map((duty) => {
      const crew = duty.type === 'air' ? duty.pilot?.name || duty.operator?.companyName || 'Air crew' : duty.driver?.name || 'Driver'
      return <div className="completion-leg" key={duty._id || duty.legIndex}><span className="completion-leg-number">0{duty.legIndex}</span><div><small>{duty.type === 'air' ? 'AIR CREW' : 'DRIVER'}</small><b>{crew}</b><span>{duty.pickup?.name || 'Pickup'} → {duty.drop?.name || 'Destination'}</span></div><strong>{Number.isFinite(Number(duty.distanceKm)) ? `${Number(duty.distanceKm).toFixed(1)} km` : '—'} · {formatDuration(Number(duty.durationMin))}</strong></div>
    })}</div>
    <div className="completion-booking-meta"><span>Booking ID: {booking?.reference || booking?._id || '—'}</span><span>Completed: {localDateTime(completedAt)}</span></div>
    <section className="completion-rating" aria-label="Rate this journey"><h3>Rate the whole service (optional)</h3><div className="completion-rating-stars" role="group" aria-label="Choose a rating from 1 to 5 stars">{[1, 2, 3, 4, 5].map((value) => <button className={`completion-star ${value <= stars ? 'selected' : ''}`} type="button" key={value} aria-label={`${value} star${value === 1 ? '' : 's'}`} aria-pressed={stars === value} onClick={() => setStars(value)}><Star size={21} fill={value <= stars ? 'currentColor' : 'none'} /></button>)}</div><textarea aria-label="Optional comment" maxLength={1000} placeholder="Add an optional comment" value={comment} onChange={(event) => setComment(event.target.value)} />{ratingSaved && <p className="completion-rating-status" role="status">Thank you. Your feedback is saved.</p>}<button className="completion-action primary completion-save-rating" type="button" disabled={ratingSaving || (!stars && !comment.trim())} onClick={onSaveRating}>{ratingSaving ? 'Saving…' : ratingSaved ? 'Update rating' : 'Save rating'}</button></section>
  </>
}

function DriverContact({ phone }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => { try { await navigator.clipboard.writeText(phone); setCopied(true); window.setTimeout(() => setCopied(false), 1600) } catch { setCopied(false) } }
  if (!phone) return <span className="tracking-muted">Contact details will appear when assigned.</span>
  return <div className="tracking-contact"><a href={`tel:${phone}`}><Phone size={15} />Call driver</a><div><b>{phone}</b><button type="button" onClick={copy} aria-label="Copy driver phone"><Copy size={14} />{copied ? 'Copied' : 'Copy'}</button></div></div>
}

function GroundDutyCard({ duty, legIndex, onRetry, retrying }) {
  const [label, index] = groundStatus[duty?.status] || ['Finding ambulance', 0]
  const etaDistance = distanceKm(duty.driver?.location, duty.pickup)
  const eta = duty.status === 'arrived_pickup' || duty.status === 'patient_onboard' || duty.status === 'in_transit'
    ? null : etaDistance === null ? duty.durationMin : Math.max(1, Math.ceil(etaDistance / 35 * 60))
  return <section className={`tracking-leg-card ground-leg ${duty.status === 'unassigned' ? 'unassigned' : ''}`}>
    <div className="tracking-leg-heading"><span className="tracking-leg-number ground-number">0{legIndex}</span><div><small>GROUND AMBULANCE</small><h2>{legIndex === 3 ? 'Hospital transfer' : 'Pickup transfer'}</h2></div><span className={`tracking-chip ${duty.status === 'completed' ? 'complete' : duty.status === 'unassigned' ? 'danger' : 'active'}`}>{label}</span></div>
    {duty.status === 'unassigned' ? <div className="tracking-unassigned"><AlertTriangle size={19} /><div><b>We couldn’t assign an ambulance yet.</b><p>Retry dispatch, or call 108 if you need immediate emergency help.</p><div><button type="button" disabled={retrying} onClick={() => onRetry(duty._id)}><RefreshCw size={15} />{retrying ? 'Retrying…' : 'Retry'}</button><a href="tel:108">Call 108</a></div></div></div> : null}
    {(duty.status === 'pending' || duty.status === 'offered') && <p className="tracking-search-message"><span />Still searching, this can take a minute</p>}
    <div className="tracking-route-points"><div><i className="pickup-dot" /><span><small>PICKUP</small><b>{duty.pickup?.name || 'Pickup location'}</b></span></div><div><i className="drop-dot" /><span><small>DROP OFF</small><b>{duty.drop?.name || 'Destination'}</b></span></div></div>
    {duty.driver && <div className="tracking-driver-card"><div className="tracking-person-mark">{(duty.driver.name || 'D').slice(0, 1).toUpperCase()}</div><div className="tracking-driver-info"><small>YOUR DRIVER</small><b>{duty.driver.name}</b><span>{duty.driver.vehicleType || 'Ambulance'} · {duty.driver.vehicleNumber || 'Vehicle details pending'}</span><span className="tracking-rating">★ {Number(duty.driver.rating || 0).toFixed(1)} rating</span></div><div className="tracking-eta"><Clock3 size={15} /><b>{eta === null ? 'Arrived' : eta ? `~${eta} min` : 'ETA pending'}</b><small>estimated</small></div></div>}
    {duty.driver && <DriverContact phone={duty.driver.phone} />}
    {index >= 0 && <div className="tracking-progress-list">{sequence.map((step, idx) => <div className={`${idx < index ? 'done' : ''} ${idx === index ? 'current' : ''}`} key={step}><i>{idx < index ? <Check size={12} /> : idx + 1}</i><span>{step}</span></div>)}</div>}
  </section>
}

function AirDutyCard({ duty, legIndex, booking, onRetry, retrying }) {
  const status = airStatus[duty?.status] || 'Operator confirming'
  return <section className="tracking-leg-card air-leg">
    <div className="tracking-leg-heading"><span className="tracking-leg-number air-number">0{legIndex}</span><div><small>AIR AMBULANCE</small><h2>Flight transfer</h2></div><span className={`tracking-chip ${duty.status === 'completed' ? 'complete' : 'air'}`}>{status}</span></div>
    <div className="tracking-route-points"><div><i className="pickup-dot" /><span><small>DEPARTURE</small><b>{duty.pickup?.name || 'Departure airport'}</b></span></div><div><i className="drop-dot" /><span><small>ARRIVAL</small><b>{duty.drop?.name || 'Arrival airport'}</b></span></div></div>
    {(duty.status === 'pending' || duty.status === 'offered') && <p className="tracking-search-message"><span />Still searching, this can take a minute</p>}
    {duty.status === 'unassigned' && <div className="tracking-unassigned"><AlertTriangle size={19} /><div><b>We couldn’t assign an air operator yet.</b><p>Retry dispatch, or call 108 if you need immediate emergency help.</p><div><button type="button" disabled={retrying} onClick={() => onRetry(duty._id)}><RefreshCw size={15} />{retrying ? 'Retrying…' : 'Retry'}</button><a href="tel:108">Call 108</a></div></div></div>}
    <div className="tracking-air-details"><span><small>OPERATOR</small><b>{duty.operator?.companyName || (duty.status === 'pending' || duty.status === 'offered' ? 'Confirming operator' : 'Air operator')}</b></span><span><small>AIRCRAFT</small><b>{duty.aircraft?.tailNumber || booking?.fleetId?.tailNumber || booking?.tailNumber || 'Assigning aircraft'}</b><small>{duty.aircraft?.model || duty.aircraft?.aircraftType || booking?.fleetId?.model || ''}</small></span><span><small>PILOT</small><b>{duty.pilot?.name || 'Crew assignment pending'}</b></span></div>
  </section>
}

export default function LiveTrackingPage() {
  const { bookingId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [booking, setBooking] = useState(null)
  const [feasibilityMessage, setFeasibilityMessage] = useState('')
  const [referralStatus, setReferralStatus] = useState(null)
  const [referralMessage, setReferralMessage] = useState('')
  const [sendingReferralMessage, setSendingReferralMessage] = useState(false)
  const [duties, setDuties] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [pickupChangeOpen, setPickupChangeOpen] = useState(false)
  const [pickupChangeStatus, setPickupChangeStatus] = useState('')
  const [cancelReason, setCancelReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [retrying, setRetrying] = useState('')
  const [mapRoute, setMapRoute] = useState([])
  const [completionModalOpen, setCompletionModalOpen] = useState(false)
  const [summaryExpanded, setSummaryExpanded] = useState(false)
  const [ratingStars, setRatingStars] = useState(0)
  const [ratingComment, setRatingComment] = useState('')
  const [ratingSaving, setRatingSaving] = useState(false)
  const [ratingSaved, setRatingSaved] = useState(false)
  const [dispatchLeadMinutes, setDispatchLeadMinutes] = useState(60)
  const [scheduleToolsEnabled, setScheduleToolsEnabled] = useState(false)
  const completionSeenFor = useRef('')
  const previousStatuses = useRef(new Map())
  const previousBookingStatus = useRef(null)
  const toastTimer = useRef(null)
  const demoStartLocation = useRef({ dutyId: '', location: null })

  const flashToast = useCallback((message, type = 'info') => {
    setToast({ message, type }); window.clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToast(null), 4200)
  }, [])
  const load = useCallback(async (initial = false) => {
    try {
      const { data } = await api.get(`/bookings/${bookingId}/tracking`)
      try { const feasibility = await api.get(`/feasibility/rider/${bookingId}/status`); setFeasibilityMessage(feasibility.data.message || '') } catch { /* Feasibility messaging is optional for older bookings. */ }
      try { const referralResponse = await api.get(`/referrals/booking/${bookingId}`); setReferralStatus(referralResponse.data.referral || null) } catch { /* Referral status is additive and optional for tracking. */ }
      setDispatchLeadMinutes(data.dispatchLeadMinutes || 60)
      setScheduleToolsEnabled(Boolean(data.scheduleToolsEnabled))
      if (previousBookingStatus.current === 'scheduled' && data.booking?.overallStatus !== 'scheduled') flashToast('Finding your ambulance now.', 'success')
      previousBookingStatus.current = data.booking?.overallStatus || null
      setBooking(data.booking)
      const loadedDuties = Array.isArray(data?.duties) ? data.duties.filter(Boolean) : []
      setDuties(loadedDuties)
      setError('')
      const nextStatuses = new Map(loadedDuties.map((duty) => [String(duty._id), duty.status]))
      if (!initial) for (const duty of loadedDuties) {
        const before = previousStatuses.current.get(String(duty._id))
        if (before && before !== duty.status) flashToast(`Leg ${duty.legIndex}: ${pretty(duty.status)}`, duty.status === 'completed' ? 'success' : 'info')
      }
      previousStatuses.current = nextStatuses
    } catch (requestError) { setError(requestError.response?.data?.message || requestError.userMessage || 'Could not load this booking.'); }
    finally { setLoading(false) }
  }, [bookingId, flashToast])
  useEffect(() => { load(true); const id = window.setInterval(() => load(), 10000); return () => { window.clearInterval(id); window.clearTimeout(toastTimer.current) } }, [load])
  useEffect(() => { setCompletionModalOpen(false); setSummaryExpanded(false); completionSeenFor.current = '' }, [bookingId])

  const onDutyUpdated = useCallback((event) => {
    const updated = event?.duty || event
    if (!updated || String(updated.bookingId || event?.bookingId) !== String(bookingId)) return
    if (updated.dutyId) setDuties((current) => current.map((duty) => String(duty._id) === String(updated.dutyId) ? { ...duty, ...updated, _id: duty._id, driver: duty.driver, operator: duty.operator, aircraft: duty.aircraft, pilot: duty.pilot } : duty))
    load()
  }, [bookingId, load])
  const onBookingUpdated = useCallback((event) => {
    if (String(event?.booking?._id) !== String(bookingId)) return
    if (event.booking?.overallStatus && event.booking.overallStatus !== booking?.overallStatus && booking?.overallStatus !== 'scheduled') flashToast(`Booking status: ${event.booking.overallStatus}`, 'success')
    setBooking((current) => ({ ...current, ...event?.booking }))
    load()
  }, [bookingId, booking?.overallStatus, flashToast, load])
  const onReferralUpdated = useCallback((event) => { if (String(event?.bookingId) === String(bookingId)) load() }, [bookingId, load])
  const onPickupRejected = useCallback((event) => { setPickupChangeStatus(`Pickup change rejected: ${event.reason || 'Please contact the operations team.'}`); flashToast('Pickup change rejected.', 'error') }, [flashToast])
  const onDriverLocation = useCallback((event) => {
    if (String(event.bookingId) !== String(bookingId)) return
    setDuties((current) => current.map((duty) => String(duty._id) === String(event.dutyId) ? { ...duty, driver: { ...duty.driver, location: event.location } } : duty))
  }, [bookingId])
  const socketHandlers = useMemo(() => ({ 'duty:updated': onDutyUpdated, 'booking:updated': onBookingUpdated, 'driver:location': onDriverLocation, 'referral:updated': onReferralUpdated, 'pickup-change:rejected': onPickupRejected }), [onDutyUpdated, onBookingUpdated, onDriverLocation, onReferralUpdated, onPickupRejected])
  useDispatchSocket(socketHandlers)

  const journeyCompleted = String(booking?._id) === String(bookingId) && booking?.overallStatus === 'completed' && duties.length === 3 && duties.every((duty) => duty?.status === 'completed')
  const completedAt = useMemo(() => {
    const dates = duties.flatMap((duty) => (duty?.timeline || []).filter((item) => item.status === 'completed' && item.at).map((item) => new Date(item.at)))
      .filter((date) => Number.isFinite(date.getTime()))
    return dates.length ? new Date(Math.max(...dates.map((date) => date.getTime()))) : booking?.updatedAt || booking?.createdAt
  }, [booking?.createdAt, booking?.updatedAt, duties])
  const closeCompletion = useCallback(() => setCompletionModalOpen(false), [])
  const viewSummary = useCallback(() => { setCompletionModalOpen(false); setSummaryExpanded(true) }, [])
  useEffect(() => {
    if (!journeyCompleted || !bookingId || completionSeenFor.current === bookingId) return
    completionSeenFor.current = bookingId
    const key = `journey_completed_seen_${bookingId}`
    let seen = false
    try {
      seen = window.localStorage.getItem(key) === '1'
      if (!seen) window.localStorage.setItem(key, '1')
    } catch { /* The per-mount ref still prevents repeat popups while storage is unavailable. */ }
    if (seen) return
    setCompletionModalOpen(true)
    flashToast('Journey completed. The patient has reached safely.', 'success')
    try { window.navigator.vibrate?.([100, 60, 140]) } catch { /* Haptics are optional and must never block the page. */ }
  }, [bookingId, flashToast, journeyCompleted])
  useEffect(() => {
    if (journeyCompleted && location.state?.viewSummary) setSummaryExpanded(true)
  }, [journeyCompleted, location.state?.viewSummary])
  useEffect(() => {
    if (!booking?.rating) { setRatingStars(0); setRatingComment(''); setRatingSaved(false); return }
    setRatingStars(Number(booking.rating.stars) || 0)
    setRatingComment(booking.rating.comment || '')
    setRatingSaved(Boolean(booking.rating.submittedAt || booking.rating.stars || booking.rating.comment))
  }, [booking?.rating?.stars, booking?.rating?.comment, booking?.rating?.submittedAt])
  const saveRating = async () => {
    if ((!ratingStars && !ratingComment.trim()) || ratingSaving) return
    setRatingSaving(true)
    try {
      const { data } = await api.post(`/bookings/${bookingId}/rating`, { stars: ratingStars || undefined, comment: ratingComment })
      setBooking((current) => current ? { ...current, rating: data.rating } : current)
      setRatingSaved(true)
      flashToast('Your feedback has been saved.', 'success')
    } catch (requestError) { flashToast(requestError.response?.data?.message || 'Could not save your feedback.', 'error') }
    finally { setRatingSaving(false) }
  }

  const mapDuty = duties.find((duty) => !['completed', 'cancelled'].includes(duty?.status)) || duties.at(-1)
  const mapLocation = mapDuty?.type === 'ground' ? mapDuty?.driver?.location : null
  useEffect(() => {
    let alive = true
    if (demoStartLocation.current.dutyId !== String(mapDuty?._id || '')) demoStartLocation.current = { dutyId: String(mapDuty?._id || ''), location: mapLocation ? { lat: mapLocation.lat, lng: mapLocation.lng } : null }
    const setFallback = () => {
      if (mapDuty?.type === 'air' && mapDuty.pickup && mapDuty.drop) setMapRoute(curvedFlightLine([mapDuty.pickup.lat, mapDuty.pickup.lng], [mapDuty.drop.lat, mapDuty.drop.lng]))
      else if (mapDuty?.pickup && mapDuty.drop) setMapRoute([[mapDuty.pickup.lat, mapDuty.pickup.lng], [mapDuty.drop.lat, mapDuty.drop.lng]])
      else setMapRoute([])
    }
    if (!mapDuty?.pickup || !mapDuty?.drop) { setMapRoute([]); return () => { alive = false } }
    if (mapDuty.type === 'air') { setFallback(); return () => { alive = false } }
    const onboard = ['patient_onboard', 'in_transit'].includes(mapDuty.status)
    const start = onboard ? mapDuty.pickup : demoStartLocation.current.location || mapDuty.pickup
    const pickupRoute = onboard ? Promise.resolve(null) : getGroundRoute(start, mapDuty.pickup)
    Promise.all([pickupRoute, getGroundRoute(mapDuty.pickup, mapDuty.drop)]).then(([approach, onward]) => {
      if (!alive) return
      setMapRoute(approach ? [...approach.geometry, ...onward.geometry.slice(1)] : onward.geometry)
    }).catch(setFallback)
    return () => { alive = false }
  }, [mapDuty?._id, mapDuty?.type, mapDuty?.status, mapDuty?.pickup?.lat, mapDuty?.pickup?.lng, mapDuty?.drop?.lat, mapDuty?.drop?.lng])
  const retry = async (dutyId) => { setRetrying(dutyId); try { await api.post(`/bookings/duties/${dutyId}/retry`); flashToast('Dispatch retry started.', 'success'); await load() } catch (requestError) { flashToast(requestError.response?.data?.message || 'Could not retry dispatch.', 'error') } finally { setRetrying('') } }
  const replyToReferral = async (event) => { event.preventDefault(); if (!referralStatus?.id || !referralMessage.trim()) return; setSendingReferralMessage(true); try { await api.post(`/referrals/${referralStatus.id}/messages`, { text: referralMessage.trim() }); setReferralMessage(''); flashToast('Your message was sent to the hospital.', 'success'); await load() } catch (requestError) { flashToast(requestError.response?.data?.message || 'Could not send your message.', 'error') } finally { setSendingReferralMessage(false) } }
  const cancel = async (event) => { event.preventDefault(); setBusy(true); try { await api.post(`/bookings/${bookingId}/cancel`, { reason: cancelReason }); setCancelOpen(false); flashToast('Booking cancelled.', 'success'); await load() } catch (requestError) { flashToast(requestError.response?.data?.message || 'Could not cancel booking.', 'error') } finally { setBusy(false) } }
  const hospitalName = booking?.hospital?.name || booking?.hospitalSnapshot?.name || duties.find((duty) => duty?.legIndex === 3)?.drop?.name || 'the hospital'
  const completionDetails = { booking, duties, completedAt, stars: ratingStars, setStars: setRatingStars, comment: ratingComment, setComment: setRatingComment, onSaveRating: saveRating, ratingSaving, ratingSaved }

  return <main className="tracking-page">
    <header className="tracking-header"><Link to="/my-bookings" className="tracking-back"><ArrowLeft size={17} /><span>My bookings</span></Link><Link to="/" className="tracking-brand"><span className="tracking-brand-mark">✚</span><b>AirAmbulance</b><small>LIVE TRACKING</small></Link><NotificationBell /><span className={`tracking-overall-chip status-${(booking?.overallStatus || 'searching').replaceAll(' ', '-')}`}>{booking?.overallStatus || 'searching'}</span>{booking?.missionType && <span className="mission-type-chip">{booking.missionType.replaceAll('_', ' ')}</span>}</header>
    <div className={`tracking-content${booking?.overallStatus === 'scheduled' ? ' tracking-content-scheduled' : ''}`}><section className="tracking-sheet"><ReferralConfirmation referral={referralStatus} message={referralMessage} setMessage={setReferralMessage} onSend={replyToReferral} sending={sendingReferralMessage} />{feasibilityMessage && <p className="tracking-feasibility-neutral" role="status">{feasibilityMessage}</p>}{booking?.overallStatus === 'scheduled' ? <><div className="tracking-booking-heading"><div><p>BOOKING {booking?.reference || ''}</p><h1>Pickup scheduled</h1><span>{booking?.hospital?.name || booking?.hospitalSnapshot?.name || 'Hospital destination'}</span><ConsentRecordLine bookingId={booking?._id} /></div><button type="button" className="tracking-cancel-link" disabled={["patient_onboard", "in_transit", "completed", "cancelled"].includes(duties.find((duty) => duty.legIndex === 1)?.status)} onClick={() => setPickupChangeOpen(true)}>Change pickup</button></div><ScheduledBookingCard key={`${booking?._id}-${booking?.scheduledFor}`} booking={{ ...booking, duties }} leadMinutes={dispatchLeadMinutes} toolsEnabled={scheduleToolsEnabled} onChanged={() => load()} /><p className="scheduled-tracking-note">Your journey switches to live tracking when dispatch begins.</p></> : <>
        <TrackingLinksPanel bookingId={bookingId} />
        {journeyCompleted && <div className="tracking-completed-banner" role="status"><span><CheckCircle2 size={22} /></span><div><b>Journey completed</b><small>The patient has reached {hospitalName} safely.</small></div><button type="button" onClick={() => setSummaryExpanded((expanded) => !expanded)}>{summaryExpanded ? 'Hide summary' : 'View summary'}</button></div>}
        {journeyCompleted && summaryExpanded && <section className="tracking-completion-inline" aria-label="Completed journey summary"><div className="tracking-completion-inline-heading"><CheckCircle2 size={19} /><h2>Journey summary</h2></div><JourneySummaryDetails {...completionDetails} /></section>}<div className="tracking-booking-heading"><div><p>BOOKING {booking?.reference || ''}</p><h1>Live transfer status</h1><span>{booking?.hospital?.name || booking?.hospitalSnapshot?.name || 'Hospital destination'} · {booking?.patient?.name || 'Patient'}</span><ConsentRecordLine bookingId={booking?._id} /></div><div>{booking?.status !== 'cancelled' && booking?.overallStatus !== 'completed' && <><button type="button" className="tracking-cancel-link" disabled={["patient_onboard", "in_transit", "completed", "cancelled"].includes(duties.find((duty) => duty.legIndex === 1)?.status)} onClick={() => setPickupChangeOpen(true)}>Change pickup</button><button type="button" className="tracking-cancel-link" onClick={() => setCancelOpen(true)}><X size={15} />Cancel</button></>}</div></div>{pickupChangeStatus && <p role="status" className="pickup-change-status">{pickupChangeStatus}</p>}
      {error && <div className="tracking-error" role="alert">{error} <button type="button" onClick={() => load(true)}>Try again</button></div>}
      {loading && !booking ? <div className="tracking-loading"><span />Loading live booking…</div> : <>
        {!error && <div className="tracking-sync"><span className="tracking-live-dot" />Live updates on · refreshes every 10 seconds</div>}
        {!['patient_onboard', 'in_transit', 'completed', 'cancelled'].includes(duties.find((duty) => duty.legIndex === 1)?.status) && booking?.mode === 'air' && <PickupEtaCard payload={{ lat: booking.patient?.lat, lng: booking.patient?.lng, departureAirportCode: duties.find((duty) => duty.legIndex === 2)?.pickup?.name?.match(/\(([A-Z]{3})\)/)?.[1], aircraftId: booking.fleetId?._id || booking.fleetId, patientToAirportMinutes: booking.journeyStages?.[0]?.time }} />}<JourneyUpdates bookingId={bookingId} /><div className="tracking-legs">{duties.map((duty) => duty.type === 'air' ? <AirDutyCard key={duty._id} duty={duty} legIndex={duty.legIndex} booking={booking} onRetry={retry} retrying={retrying === duty._id} /> : <GroundDutyCard key={duty._id} duty={duty} legIndex={duty.legIndex} onRetry={retry} retrying={retrying === duty._id} />)}</div>
        {booking?.overallStatus === 'cancelled' && <p className="tracking-cancelled-note">This booking was cancelled{booking.cancellationReason ? `: ${booking.cancellationReason}` : '.'}</p>}
        <div className="tracking-footer"><span>Estimated transfer · {formatMoney(booking?.totalCost)}</span><a href="tel:108"><AlertTriangle size={14} />Emergency 108</a></div>
      </>}</>}</section>{booking?.overallStatus !== 'scheduled' && <section className="tracking-map" aria-label="Demo live transfer map"><DispatchMap duty={mapDuty} location={mapLocation} route={mapRoute} mode={mapDuty?.type || 'ground'} demoLeg={mapDuty} bottomPadding={290} /><div className="tracking-map-label"><span className="tracking-live-dot" />DEMO LIVE MAP</div>{mapDuty && <div className="demo-map-eta"><DemoEtaCard leg={mapDuty} duties={duties} route={mapRoute} /></div>}</section>}</div>
    {pickupChangeOpen && <PickupChangeModal bookingId={bookingId} pickup={duties.find((duty) => duty.legIndex === 1)?.pickup} onClose={() => setPickupChangeOpen(false)} onSubmitted={(change) => { setPickupChangeStatus(change.status === 'pending_review' ? 'Waiting for approval' : 'Pickup updated'); load() }} />}
    {cancelOpen && <div className="tracking-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setCancelOpen(false) }}><form className="tracking-cancel-modal" onSubmit={cancel}><button type="button" className="tracking-modal-close" aria-label="Close" onClick={() => setCancelOpen(false)}><X size={18} /></button><span className="tracking-modal-icon"><AlertTriangle size={21} /></span><p>BOOKING CANCELLATION</p><h2>Cancel this transfer?</h2><span>Your dispatch team will be notified. Please tell us why you’re cancelling.</span><label>Reason<textarea required minLength={3} maxLength={500} rows={3} value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder="Add a brief reason" /></label><div><button type="button" onClick={() => setCancelOpen(false)} disabled={busy}>Keep booking</button><button type="submit" disabled={busy || cancelReason.trim().length < 3}>{busy ? 'Cancelling…' : 'Confirm cancellation'}</button></div></form></div>}
    {journeyCompleted && completionModalOpen && <CompletionModal title="Journey completed" description={`The patient has reached ${hospitalName} safely.`} label="Journey completion" onClose={closeCompletion} actions={<><button className="completion-action" type="button" onClick={closeCompletion} data-modal-initial>Done</button><button className="completion-action" type="button" onClick={viewSummary}>View summary</button><button className="completion-action primary" type="button" onClick={() => navigate('/', { replace: true })}>Book another journey</button></>}><JourneySummaryDetails {...completionDetails} /></CompletionModal>}
    <Toast message={toast?.message} type={toast?.type} onClose={() => setToast(null)} />
  </main>
}
