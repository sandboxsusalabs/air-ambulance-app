import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, Clock3, Cross, HeartPulse, MapPin, Radio, ShieldCheck, Truck, Wifi, WifiOff } from 'lucide-react'
import api from '../services/api'
import { getGroundRoute } from '../services/journeyService'
import { getCurrentPosition } from '../utils/geo'
import DispatchMap from '../components/dispatch/DispatchMap'
import DemoEtaCard from '../components/dispatch/DemoEtaCard'
import ErrorBoundary from '../components/ErrorBoundary'
import CompletionModal from '../components/CompletionModal'
import IncomingDutyOverlay from '../components/dispatch/IncomingDutyOverlay'
import { ContactControl, DutyStepper, NavigateLink, OnlinePill, StatusBadge, Toast } from '../components/dispatch/DispatchUi'
import { dutyIdOf, formatMoney } from '../utils/dispatch'
import useDispatchSocket from '../hooks/useDispatchSocket'
import NotificationBell from '../components/NotificationBell'
import useIncomingAudio from '../hooks/useIncomingAudio'
import './dispatch.css'

const statusSteps = [
  { status: 'accepted', label: 'Accepted' }, { status: 'en_route_to_pickup', label: 'To pickup' }, { status: 'arrived_pickup', label: 'At pickup' },
  { status: 'patient_onboard', label: 'Onboard' }, { status: 'in_transit', label: 'In transit' }, { status: 'completed', label: 'Complete' },
]
const nextStatus = { accepted: ['en_route_to_pickup', 'Start to pickup'], en_route_to_pickup: ['arrived_pickup', 'Arrived at pickup'], arrived_pickup: ['patient_onboard', 'Patient onboard'], patient_onboard: ['in_transit', 'Start transport'], in_transit: ['completed', 'Completed'] }
const todayDefault = { accepted: 0, completed: 0, missed: 0, earnings: 0 }

export default function DriverDashboard() {
  const [profile, setProfile] = useState(null)
  const [stats, setStats] = useState(todayDefault)
  const [pending, setPending] = useState([])
  const [incoming, setIncoming] = useState(null)
  const [duty, setDuty] = useState(null)
  const [location, setLocation] = useState(null)
  const [route, setRoute] = useState([])
  const [toast, setToast] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [completed, setCompleted] = useState(null)
  const [pickupUpdate, setPickupUpdate] = useState(null)
  const [onlineBusy, setOnlineBusy] = useState(false)
  const [wakeSupported, setWakeSupported] = useState(false)
  const wakeLock = useRef(null)
  const pollBusy = useRef(false)
  const locationPermissionDenied = useRef(false)
  const toastTimer = useRef(null)
  const online = Boolean(profile?.isOnline)
  const { unlock, unlocked } = useIncomingAudio(Boolean(incoming))

  const flashToast = useCallback((message, type = 'info') => {
    setToast({ message, type })
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 3800)
  }, [])

  const refresh = useCallback(async ({ initial = false } = {}) => {
    try {
      const [profileResponse, activeResponse, pendingResponse] = await Promise.all([
        api.get('/driver/profile'), api.get('/driver/duties/active'), api.get('/driver/duties/pending'),
      ])
      setProfile(profileResponse.data.driver)
      setStats(profileResponse.data.statsToday || todayDefault)
      const restored = activeResponse.data.duties?.[0] || profileResponse.data.activeDuty || null
      setDuty(restored)
      const offers = pendingResponse.data.duties || []
      setPending(offers)
      setIncoming((current) => current && offers.some((item) => dutyIdOf(item) === dutyIdOf(current)) ? current : restored ? null : offers[0] || null)
    } catch (error) {
      if (error.response?.status === 401) flashToast('Your session expired. Please sign in again.', 'error')
      else if (initial) flashToast(error.userMessage || 'Could not load driver details.', 'error')
    } finally { if (initial) setLoading(false) }
  }, [flashToast])

  useEffect(() => { refresh({ initial: true }); const interval = window.setInterval(() => { if (!pollBusy.current) { pollBusy.current = true; refresh().finally(() => { pollBusy.current = false }) } }, 5000); return () => { clearInterval(interval); clearTimeout(toastTimer.current) } }, [refresh])

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('dispatch:native-exit-state', { detail: { activeDuty: Boolean(duty) } }))
    return () => window.dispatchEvent(new CustomEvent('dispatch:native-exit-state', { detail: { activeDuty: false } }))
  }, [duty])

  const onOffer = useCallback((offer) => {
    setPending((current) => current.some((item) => dutyIdOf(item) === offer.dutyId) ? current : [offer, ...current])
    setIncoming((current) => dutyIdOf(current) === offer.dutyId ? current : current || offer)
  }, [])
  const onExpired = useCallback((event) => {
    setPending((current) => current.filter((item) => dutyIdOf(item) !== event.dutyId))
    setIncoming((current) => dutyIdOf(current) === event.dutyId ? null : current)
    flashToast('Missed offer. Finding your next dispatch.', 'error')
  }, [flashToast])
  const onDutyUpdated = useCallback((event) => {
    const updated = event.duty || event
    if (event.pickupChanged && updated.legIndex === 1) setPickupUpdate(event.locationChange || { new: updated.pickup, distanceMovedKm: 0 })
    const id = updated._id || updated.dutyId
    if (updated.assignedTo?.kind === 'driver' && String(updated.assignedTo.ref) === String(profile?._id)) setDuty((current) => current?._id === id || !current ? updated : current)
    if (updated.status && updated.status !== 'offered') {
      setPending((current) => current.filter((item) => dutyIdOf(item) !== id))
      setIncoming((current) => dutyIdOf(current) === id ? null : current)
    }
  }, [profile?._id])
  const handlers = useMemo(() => ({ 'duty:offer': onOffer, 'duty:offer_expired': onExpired, 'duty:updated': onDutyUpdated }), [onOffer, onExpired, onDutyUpdated])
  useDispatchSocket(handlers)

  useEffect(() => {
    if (!online) { wakeLock.current?.release?.().catch?.(() => {}); wakeLock.current = null; setWakeSupported(false); return undefined }
    let alive = true
    const requestLock = async () => {
      if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return
      try { wakeLock.current = await navigator.wakeLock.request('screen'); if (alive) setWakeSupported(true); wakeLock.current.addEventListener('release', () => { wakeLock.current = null }) } catch { if (alive) setWakeSupported(false) }
    }
    requestLock()
    document.addEventListener('visibilitychange', requestLock)
    return () => { alive = false; document.removeEventListener('visibilitychange', requestLock); wakeLock.current?.release?.().catch?.(() => {}); wakeLock.current = null }
  }, [online])

  useEffect(() => {
    if (!online) return undefined
    let alive = true
    locationPermissionDenied.current = false
    const updateLocation = async () => {
      if (locationPermissionDenied.current) return
      try {
        const position = await getCurrentPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 })
        const coords = { lat: position.coords.latitude, lng: position.coords.longitude }
        if (!alive) return
        setLocation(coords)
        const { data } = await api.post('/driver/location', coords)
        if (alive) setProfile((current) => current ? { ...current, location: data.driver.location } : current)
      } catch (error) {
        if (!alive) return
        if (error.message === 'Location permission was denied.') { locationPermissionDenied.current = true; flashToast('Location permission denied. Allow location access in Android settings, then go online again.', 'error') }
        else flashToast('Location update unavailable. Check location access.', 'error')
      }
    }
    updateLocation()
    const timer = window.setInterval(updateLocation, 10000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [online, flashToast])

  useEffect(() => {
    const currentLocation = location || profile?.location
    if (!duty) { setRoute([]); return undefined }
    let alive = true
    const start = currentLocation || duty.pickup
    const destination = duty.status === 'patient_onboard' || duty.status === 'in_transit' ? duty.drop : duty.pickup
    const fetchRoute = async () => {
      try {
        if (duty.status === 'patient_onboard' || duty.status === 'in_transit') {
          const points = await getGroundRoute(start, duty.drop)
          if (alive) setRoute(points.geometry)
        } else {
          const [pickupRoute, destinationRoute] = await Promise.all([getGroundRoute(start, duty.pickup), getGroundRoute(duty.pickup, duty.drop)])
          if (alive) setRoute([...pickupRoute.geometry, ...destinationRoute.geometry.slice(1)])
        }
      } catch {
        const legs = duty.status === 'patient_onboard' || duty.status === 'in_transit' ? [start, duty.drop] : [start, duty.pickup, duty.drop]
        if (alive) setRoute(legs.filter(Boolean).map((point) => [point.lat, point.lng]))
      }
    }
    if (start && destination) fetchRoute()
    return () => { alive = false }
  }, [duty?._id, duty?.status, duty?.pickup?.lat, duty?.pickup?.lng, location?.lat, location?.lng, profile?.location?.lat, profile?.location?.lng])

  const toggleOnline = async () => {
    unlock()
    setOnlineBusy(true)
    try {
      if (!online) {
        try { await getCurrentPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }) }
        catch (error) {
          if (error.message === 'Location permission was denied.') throw new Error('Location permission denied. Allow location access in Android settings to go online.')
          throw error
        }
      }
      const { data } = await api.post(online ? '/driver/offline' : '/driver/online')
      setProfile((current) => ({ ...current, ...data.driver }))
      if (!online) flashToast('You are online and ready for dispatch.', 'success')
    } catch (error) { flashToast(error.response?.data?.message || error.userMessage || 'Could not update availability.', 'error') }
    finally { setOnlineBusy(false) }
  }

  const acceptOffer = async () => {
    if (!incoming) return
    setBusy(true)
    try {
      const { data } = await api.post(`/duties/${incoming._id || incoming.dutyId}/accept`)
      setDuty(data.duty); setIncoming(null); setPending((items) => items.filter((item) => item._id !== data.duty._id));
      await refresh(); flashToast('Duty accepted. Safe travels.', 'success')
    } catch (error) { flashToast(error.response?.data?.message || 'This duty is no longer available.', 'error'); setIncoming(null); refresh() }
    finally { setBusy(false) }
  }
  const declineOffer = async () => {
    if (!incoming) return
    const id = incoming._id || incoming.dutyId
    setBusy(true)
    try { await api.post(`/duties/${id}/decline`); setPending((items) => items.filter((item) => item._id !== id)); setIncoming(null); flashToast('Offer declined.', 'info') }
    catch (error) { flashToast(error.response?.data?.message || 'The offer has already expired.', 'error'); setIncoming(null) }
    finally { setBusy(false) }
  }
  const missedOffer = useCallback(() => {
    const id = dutyIdOf(incoming)
    setPending((items) => items.filter((item) => dutyIdOf(item) !== id)); setIncoming(null); flashToast('Missed offer. Stay online for the next duty.', 'error')
  }, [incoming, flashToast])

  const advanceDuty = async () => {
    if (!duty || busy) return
    const next = nextStatus[duty.status]
    if (!next) return
    setBusy(true)
    try {
      const { data } = await api.post(`/duties/${duty._id}/status`, { status: next[0] })
      if (next[0] === 'completed') {
        setCompleted(data.duty); setDuty(null); await refresh(); flashToast('Duty completed. Earnings added to today’s summary.', 'success')
      } else setDuty((current) => ({ ...current, ...data.duty, booking: current?.booking }))
    } catch (error) { flashToast(error.response?.data?.message || 'Could not update duty status.', 'error') }
    finally { setBusy(false) }
  }

  const closeCompletion = useCallback(() => setCompleted(null), [])
  const goOnlineForNextDuty = async () => {
    setOnlineBusy(true)
    try {
      const { data } = await api.post('/driver/online')
      setProfile((current) => current ? { ...current, ...data.driver } : data.driver)
      setCompleted(null)
      flashToast('You are online and ready for the next duty.', 'success')
    } catch (error) { flashToast(error.response?.data?.message || 'Could not go online.', 'error') }
    finally { setOnlineBusy(false) }
  }

  const routeTarget = duty?.status === 'patient_onboard' || duty?.status === 'in_transit' ? duty.drop : duty?.pickup
  const initials = profile?.user?.name?.split(/\s+/).map((word) => word[0]).slice(0, 2).join('') || 'DR'
  return <main className="dispatch-page driver-page">
    <header className="dispatch-header"><a className="dispatch-logo" href="/"><span className="dispatch-logo-icon"><Cross size={18} /></span><b>AirCare</b><small>DRIVER</small></a><div className="dispatch-header-meta"><NotificationBell /><span className="dispatch-header-user"><i>{initials}</i><b>{profile?.user?.name || 'Driver'}</b></span><OnlinePill online={online} /></div></header>
    <div className="dispatch-layout driver-layout"><ErrorBoundary compact><section className="dispatch-panel driver-panel" aria-label="Driver controls">
      <div className="dispatch-panel-heading"><div><p className="dispatch-eyebrow">YOUR SHIFT</p><h1>Driver center</h1><p>{pending.length ? `${pending.length} live duty offer${pending.length === 1 ? '' : 's'} · ` : ''}Stay ready for nearby transfers.</p></div></div>
      <div className={`online-control ${online ? 'online' : ''}`}><div className="online-control-symbol">{online ? <Wifi size={21} /> : <WifiOff size={21} />}</div><div className="online-control-copy"><b>{online ? 'You’re available' : 'You’re offline'}</b><small>{online ? wakeSupported ? 'Dispatch alerts are on · screen stays awake' : 'Ready to receive nearby duties' : 'Go online to receive duty offers'}</small></div><button type="button" className={`online-switch ${online ? 'checked' : ''}`} role="switch" aria-checked={online} aria-label={online ? 'Go offline' : 'Go online'} onClick={toggleOnline} disabled={onlineBusy}><i /></button></div>
      <section className="dispatch-stats-grid" aria-label="Today's driver stats"><div><span><Radio size={15} /></span><b>{stats.accepted || 0}</b><small>Accepted</small></div><div><span><CheckCircle2 size={15} /></span><b>{stats.completed || 0}</b><small>Completed</small></div><div><span className="missed-stat"><Clock3 size={15} /></span><b>{stats.missed || 0}</b><small>Missed</small></div><div><span><HeartPulse size={15} /></span><b>{formatMoney(stats.earnings)}</b><small>Earned today</small></div></section>
      <section className="driver-vehicle-card"><div className="dispatch-section-title"><div><p className="dispatch-eyebrow">YOUR VEHICLE</p><h2>Ambulance details</h2></div><Truck size={19} /></div><div className="driver-vehicle-info"><div className="vehicle-symbol"><Truck size={23} /></div><div><b>{profile?.vehicleType || '—'} ambulance</b><small>{profile?.vehicleNumber || 'Vehicle number unavailable'}</small></div><span className="vehicle-rating">★ {Number(profile?.rating || 0).toFixed(1)}</span></div><div className="driver-vehicle-bottom"><span>License <b>{profile?.licenseNo || '—'}</b></span><span>Base city <b>{profile?.city || '—'}</b></span></div></section>
      {duty ? <section className="active-duty-card">{pickupUpdate && <aside role="status" className="pickup-driver-banner"><b>Pickup location updated</b><span>{pickupUpdate.new?.address || pickupUpdate.new?.name} {pickupUpdate.new?.note ? ` -  ${pickupUpdate.new.note}` : ""}  -  {Number(pickupUpdate.distanceMovedKm || 0).toFixed(1)} km moved</span><NavigateLink point={{ lat: duty.pickup?.lat, lng: duty.pickup?.lng }} /><button type="button" onClick={() => setPickupUpdate(null)}>Acknowledge</button></aside>}<div className="dispatch-section-title"><div><p className="dispatch-eyebrow">ACTIVE TRANSFER</p><h2>Duty in progress</h2></div><StatusBadge status={duty.status} /></div><DutyStepper duty={duty} labels={statusSteps} /><DemoEtaCard leg={duty} route={route} compact /><div className="active-duty-route"><div><MapPin size={15} /><span><small>PICKUP</small><b>{duty.pickup?.name}</b></span></div><div><MapPin size={15} /><span><small>DROP OFF</small><b>{duty.drop?.name}</b></span></div></div><div className="active-duty-actions"><NavigateLink point={routeTarget} /><button className="dispatch-primary-button" type="button" onClick={advanceDuty} disabled={busy}>{busy ? 'Updating…' : nextStatus[duty.status]?.[1] || 'Update duty'}<ArrowRight size={16} /></button></div><ContactControl phone={duty.booking?.patient?.phone || duty.patientInfo?.phone} /></section>
        : <section className="driver-empty-duty"><span><MapPin size={21} /></span><div><b>{online ? 'Waiting for a nearby duty' : 'No active duty'}</b><small>{online ? 'Your availability and location are shared while online.' : 'Your next duty will appear here.'}</small></div><StatusBadge status={online ? 'available' : 'offline'} /></section>}
      {completed && <section className="completion-summary"><span><CheckCircle2 size={18} /></span><div><small>TRANSFER COMPLETE</small><b>{completed.pickup?.name} → {completed.drop?.name}</b><span>You earned {formatMoney(completed.fare)}</span></div><button type="button" aria-label="Dismiss summary" onClick={() => setCompleted(null)}>×</button></section>}
      <div className="dispatch-panel-footnote"><ShieldCheck size={14} /> Indicative fares and distances · {unlocked ? 'Incoming sound enabled' : 'Tap online to enable alerts'}</div>
    </section></ErrorBoundary><section className="dispatch-map-panel" aria-label="Driver map"><DispatchMap location={location || profile?.location} duty={duty || incoming} route={route} demoLeg={duty} bottomPadding={300} /><div className="map-floating-label"><span className="map-live-dot" />{duty ? 'DEMO ACTIVE ROUTE' : online ? 'DRIVER LOCATION' : 'DISPATCH MAP'}</div>{duty && <div className="demo-map-eta"><DemoEtaCard leg={duty} route={route} compact /></div>}</section></div>
    {loading && <div className="dispatch-loading"><span className="dispatch-spinner" />Loading your driver profile…</div>}
    <Toast message={toast?.message} type={toast?.type} onClose={() => setToast(null)} />
    {completed && <CompletionModal title="Duty completed" description="Your patient transfer is complete." label="Duty completion" onClose={closeCompletion} actions={<><button className="completion-action" type="button" onClick={closeCompletion}>Back to dashboard</button><button className="completion-action primary" type="button" onClick={goOnlineForNextDuty} disabled={onlineBusy}>{onlineBusy ? 'Going online…' : 'Go online for the next duty'}</button></>}>
      <div className="completion-summary-route"><span>{completed.pickup?.name || 'Pickup'}</span><ArrowRight size={16} /><span>{completed.drop?.name || 'Destination'}</span></div>
      <div className="completion-summary-grid"><div className="completion-summary-metric"><small>Fare earned</small><b>{formatMoney(completed.fare)}</b></div><div className="completion-summary-metric"><small>Distance</small><b>{Number.isFinite(Number(completed.distanceKm)) ? `${Number(completed.distanceKm).toFixed(1)} km` : '—'}</b></div><div className="completion-summary-metric"><small>Duty time</small><b>{Number.isFinite(Number(completed.durationMin)) ? `${Math.round(Number(completed.durationMin))} min` : '—'}</b></div><div className="completion-summary-metric"><small>Today's earnings</small><b>{formatMoney(stats.earnings)}</b></div></div>
    </CompletionModal>}
    {incoming && !duty && <IncomingDutyOverlay duty={incoming} kind="ground" onAccept={acceptOffer} onDecline={declineOffer} onMissed={missedOffer} accepting={busy} />}
  </main>
}
