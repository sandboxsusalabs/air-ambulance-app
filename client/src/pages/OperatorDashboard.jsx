import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, ArrowRight, BellRing, Building2, CheckCircle2, Plane, RefreshCw, Users, Volume2, VolumeX, Wrench } from 'lucide-react'
import api from '../services/api'
import { curvedFlightLine } from '../utils/geo'
import DispatchMap from '../components/dispatch/DispatchMap'
import DemoEtaCard from '../components/dispatch/DemoEtaCard'
import ErrorBoundary from '../components/ErrorBoundary'
import CompletionModal from '../components/CompletionModal'
import IncomingDutyOverlay from '../components/dispatch/IncomingDutyOverlay'
import OperatorQuoteRequests from '../components/OperatorQuoteRequests'
import FeasibilityDutyLink from '../components/FeasibilityDutyLink'
import { DutyStepper, OnlinePill, StatusBadge, Toast } from '../components/dispatch/DispatchUi'
import { dutyIdOf, formatMoney } from '../utils/dispatch'
import useDispatchSocket from '../hooks/useDispatchSocket'
import NotificationBell from '../components/NotificationBell'
import useIncomingAudio from '../hooks/useIncomingAudio'
import useQuoteAlertEffects from '../hooks/useQuoteAlertEffects'
import { quoteAlertPollIntervalMs } from '../config/quoteAlerts'
import './dispatch.css'
import './operatorPortalBadge.css'

const operatorSteps = [
  { status: 'accepted', label: 'Crew briefed' }, { status: 'en_route_to_pickup', label: 'Departed' }, { status: 'arrived_pickup', label: 'In flight' }, { status: 'in_transit', label: 'In flight' }, { status: 'completed', label: 'Landed' },
]
const getAirOffer = (duty) => duty?.offer || [...(duty?.offers || [])].reverse().find((item) => item.outcome === 'pending')
const idOf = (value) => value?._id || value
const flightTime = (duty) => {
  const accepted = duty?.timeline?.find((item) => item.status === 'accepted')?.at
  const completed = duty?.timeline?.find((item) => item.status === 'completed')?.at
  const elapsed = accepted && completed ? (new Date(completed).getTime() - new Date(accepted).getTime()) / 60000 : Number(duty?.durationMin)
  return Number.isFinite(elapsed) && elapsed >= 0 ? `${Math.max(1, Math.round(elapsed))} min` : '—'
}

export default function OperatorDashboard() {
  const [dashboard, setDashboard] = useState(null)
  const [operatorTab, setOperatorTab] = useState('operations')
  const [pending, setPending] = useState([])
  const [incoming, setIncoming] = useState(null)
  const [aircraftId, setAircraftId] = useState('')
  const [pilotId, setPilotId] = useState('')
  const [activeDuty, setActiveDuty] = useState(null)
  const [completedDuty, setCompletedDuty] = useState(null)
  const [route, setRoute] = useState([])
  const [toast, setToast] = useState(null)
  const [quoteSummary, setQuoteSummary] = useState({ newRequests: 0, revisedRequests: 0, unreadQuestions: 0, total: 0 })
  const [quoteToast, setQuoteToast] = useState(null)
  const [quoteOpenId, setQuoteOpenId] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [complianceStatus, setComplianceStatus] = useState('')
  const [complianceIssues, setComplianceIssues] = useState([])
  const [readinessOpen, setReadinessOpen] = useState(false)
  const [readinessReasons, setReadinessReasons] = useState([])
  const [documentAlertCount, setDocumentAlertCount] = useState(0)
  const pollBusy = useRef(false)
  const toastTimer = useRef(null)
  const quoteToastTimer = useRef(null)
  const selectedForDuty = useRef('')
  const { unlock, unlocked } = useIncomingAudio(Boolean(incoming))
  const { muted: quoteAlertsMuted, setMuted: setQuoteAlertsMuted, notify: notifyQuoteAlert } = useQuoteAlertEffects(quoteSummary.total)
  const fleet = dashboard?.fleet || []

  const flashToast = useCallback((message, type = 'info') => {
    setToast({ message, type }); window.clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToast(null), 3800)
  }, [])
  const clearQuoteOpenId = useCallback(() => setQuoteOpenId(''), [])
  const refreshQuoteSummary = useCallback(async () => {
    try { const { data } = await api.get('/operator/quotes/summary'); setQuoteSummary({ newRequests: Number(data.newRequests) || 0, revisedRequests: Number(data.revisedRequests) || 0, unreadQuestions: Number(data.unreadQuestions) || 0, total: Number(data.total) || 0 }) } catch { /* The live quote socket remains active while polling retries. */ }
  }, [])
  const showQuoteToast = useCallback((quote, title = 'New quote request') => {
    const departure = quote?.mission?.airports?.departure?.name?.split(' (')[0] || 'Departure'
    const arrival = quote?.mission?.airports?.arrival?.name?.split(' (')[0] || quote?.mission?.hospitalSnapshot?.name || 'Destination'
    setQuoteToast({ quoteId: quote?._id, message: `${title}: ${departure} to ${arrival}` })
    window.clearTimeout(quoteToastTimer.current)
    quoteToastTimer.current = window.setTimeout(() => setQuoteToast(null), 9000)
    return `${departure} to ${arrival}`
  }, [])
  useEffect(() => {
    refreshQuoteSummary()
    const timer = window.setInterval(refreshQuoteSummary, quoteAlertPollIntervalMs)
    return () => { window.clearInterval(timer); window.clearTimeout(quoteToastTimer.current) }
  }, [refreshQuoteSummary])
  const refresh = useCallback(async ({ initial = false } = {}) => {
    try {
      const [dashboardResponse, pendingResponse] = await Promise.all([api.get('/operator/dashboard'), api.get('/operator/duties/pending')])
      setDashboard(dashboardResponse.data)
      const active = dashboardResponse.data.activeDuties?.[0] || null
      setActiveDuty((current) => {
        if (!active) return null
        return current?._id === active._id ? { ...current, ...active } : active
      })
      const nextPending = pendingResponse.data.duties || []
      setPending(nextPending)
      setIncoming((current) => current && nextPending.some((item) => dutyIdOf(item) === dutyIdOf(current)) ? current : nextPending[0] || null)
    } catch (error) {
      if (initial) flashToast(error.userMessage || 'Could not load operator dashboard.', 'error')
    } finally { if (initial) setLoading(false) }
  }, [flashToast])
  useEffect(() => { refresh({ initial: true }); const timer = window.setInterval(() => { if (!pollBusy.current) { pollBusy.current = true; refresh().finally(() => { pollBusy.current = false }) } }, 5000); return () => { clearInterval(timer); clearTimeout(toastTimer.current) } }, [refresh])
  useEffect(() => { api.get('/operator/compliance').then(({ data }) => { setComplianceStatus(data.operator?.status || data.operator || ''); setComplianceIssues(data.details?.issues || []); setReadinessReasons(data.readiness?.reasons || []) }).catch(() => {}) }, [])

  const onOffer = useCallback((offer) => { setPending((items) => items.some((item) => dutyIdOf(item) === offer.dutyId) ? items : [offer, ...items]); setIncoming((current) => dutyIdOf(current) === offer.dutyId ? current : current || offer) }, [])
  const onExpired = useCallback((event) => { setPending((items) => items.filter((item) => dutyIdOf(item) !== event.dutyId)); setIncoming((current) => dutyIdOf(current) === event.dutyId ? null : current); flashToast('Air offer expired.', 'error') }, [flashToast])
  const onDutyUpdated = useCallback((event) => {
    const updated = event?.duty || event
    if (!updated) return
    const id = updated._id || updated.dutyId
    if (updated.status === 'completed') {
      setPending((items) => items.filter((item) => dutyIdOf(item) !== id))
      setIncoming((current) => dutyIdOf(current) === id ? null : current)
      refresh()
      return
    }
    if (updated.assignedTo?.kind === 'operator' && String(updated.assignedTo.ref) === String(dashboard?.operator?._id)) setActiveDuty((current) => current?._id === id || !current ? {
      ...current,
      ...updated,
      _id: current?._id || updated._id || updated.dutyId,
      aircraft: current?.aircraft || updated.aircraft || null,
      pilot: current?.pilot || updated.pilot || null,
      booking: current?.booking || updated.booking || null,
    } : current)
    if (updated.status && updated.status !== 'offered') { setPending((items) => items.filter((item) => dutyIdOf(item) !== id)); setIncoming((current) => dutyIdOf(current) === id ? null : current) }
  }, [dashboard?.operator?._id, refresh])
  const onQuoteNew = useCallback((event) => {
    const quote = event?.quote || {}
    const routeName = showQuoteToast(quote)
    notifyQuoteAlert('New quote request', routeName)
    setQuoteSummary((current) => ({ ...current, newRequests: current.newRequests + 1, total: current.total + 1 }))
    refreshQuoteSummary()
  }, [notifyQuoteAlert, refreshQuoteSummary, showQuoteToast])
  const onQuoteUpdated = useCallback((event) => {
    refreshQuoteSummary()
    if (event?.activity === 'question' && event.actorRole === 'rider') {
      const routeName = showQuoteToast(event.quote, 'New rider question')
      notifyQuoteAlert('New rider question', routeName)
    }
  }, [notifyQuoteAlert, refreshQuoteSummary, showQuoteToast])
  const onDocumentExpiry = useCallback((event) => { setDocumentAlertCount((count) => count + 1); flashToast(`${event?.title || 'A document'} ${event?.days === 0 ? 'expires today' : `expires in ${event?.days} days`}.`, 'info') }, [flashToast])
  const handlers = useMemo(() => ({ 'duty:offer': onOffer, 'duty:offer_expired': onExpired, 'duty:updated': onDutyUpdated, 'quote:new': onQuoteNew, 'quote:updated': onQuoteUpdated, 'operator:document-expiry': onDocumentExpiry }), [onOffer, onExpired, onDutyUpdated, onQuoteNew, onQuoteUpdated, onDocumentExpiry])
  useDispatchSocket(handlers)

  const offer = useMemo(() => getAirOffer(incoming), [incoming])
  const offeredAircraftId = idOf(offer?.aircraft || incoming?.aircraft)
  const offeredAircraft = fleet.find((item) => String(item._id) === String(offeredAircraftId))
  const offeredAirportId = idOf(offeredAircraft?.baseAirport)
  const selectableAircraft = fleet.filter((item) => (item.status === 'available' || String(item._id) === String(offeredAircraftId)) && (!offeredAirportId || String(idOf(item.baseAirport)) === String(offeredAirportId)))
  const selectedAircraft = selectableAircraft.find((item) => String(item._id) === String(aircraftId)) || offeredAircraft
  const availablePilots = selectedAircraft?.pilots?.filter((item) => item.status === 'available') || []
  useEffect(() => {
    if (!incoming) { selectedForDuty.current = ''; setAircraftId(''); setPilotId(''); return }
    const dutyKey = incoming._id || incoming.dutyId
    if (selectedForDuty.current === dutyKey) return
    selectedForDuty.current = dutyKey
    const selected = offeredAircraftId || ''
    setAircraftId(selected)
    const aircraft = fleet.find((item) => String(item._id) === String(selected))
    setPilotId(aircraft?.pilots?.find((item) => item.status === 'available')?._id || '')
  }, [incoming?._id, offeredAircraftId, fleet])
  useEffect(() => {
    if (!incoming || pilotId || !aircraftId) return
    const available = fleet.find((item) => String(item._id) === String(aircraftId))?.pilots?.find((pilot) => pilot.status === 'available')
    if (available) setPilotId(available._id)
  }, [incoming, pilotId, aircraftId, fleet])

  const acceptOffer = async () => {
    if (!incoming || !aircraftId || !pilotId) return
    setBusy(true)
    try {
      const { data } = await api.post(`/operator/duties/${incoming._id || incoming.dutyId}/accept`, { aircraftId, pilotId })
      const acceptedDuty = data?.duty
      setIncoming(null); setPending((items) => items.filter((item) => item._id !== acceptedDuty?._id)); setActiveDuty(acceptedDuty || null)
      await refresh(); flashToast('Air duty accepted. Crew is assigned.', 'success')
    } catch (error) { flashToast(error.response?.data?.message || 'This air duty is no longer available.', 'error'); setIncoming(null); refresh() }
    finally { setBusy(false) }
  }
  const declineOffer = async () => {
    if (!incoming) return
    const id = incoming._id || incoming.dutyId; setBusy(true)
    try { await api.post(`/duties/${id}/decline`); setIncoming(null); setPending((items) => items.filter((item) => item._id !== id)); flashToast('Air offer declined.', 'info') }
    catch (error) { flashToast(error.response?.data?.message || 'Offer has already expired.', 'error'); setIncoming(null) }
    finally { setBusy(false) }
  }
  const missedOffer = useCallback(() => { const id = dutyIdOf(incoming); setPending((items) => items.filter((item) => dutyIdOf(item) !== id)); setIncoming(null); flashToast('Missed air offer.', 'error') }, [incoming, flashToast])
  const closeCompletion = useCallback(() => setCompletedDuty(null), [])

  const advanceDuty = async () => {
    if (!activeDuty || busy) return
    setBusy(true)
    try {
      if (activeDuty.status === 'arrived_pickup') await api.post(`/duties/${activeDuty._id}/status`, { status: 'patient_onboard' })
      const next = { accepted: 'en_route_to_pickup', en_route_to_pickup: 'arrived_pickup', arrived_pickup: 'in_transit', patient_onboard: 'in_transit', in_transit: 'completed' }[activeDuty.status]
      if (!next) return
      const { data } = await api.post(`/duties/${activeDuty._id}/status`, { status: next })
      if (next === 'completed') {
        setCompletedDuty({ ...activeDuty, ...(data?.duty || {}), status: 'completed', aircraft: activeDuty.aircraft || data?.duty?.aircraft || null, pilot: activeDuty.pilot || data?.duty?.pilot || null, booking: activeDuty.booking || data?.duty?.booking || null })
        setActiveDuty(null)
        flashToast('Aircraft landed. Ground transfer has been notified.', 'success')
        await refresh()
      }
      else setActiveDuty((current) => current ? ({ ...current, ...(data?.duty || {}), aircraft: current.aircraft || data?.duty?.aircraft || null, pilot: current.pilot || data?.duty?.pilot || null, booking: current.booking || data?.duty?.booking || null }) : data?.duty || null)
    } catch (error) { flashToast(error.response?.data?.message || 'Could not update air duty.', 'error'); refresh() }
    finally { setBusy(false) }
  }

  useEffect(() => {
    if (!activeDuty?.pickup || !activeDuty?.drop) { setRoute([]); return }
    setRoute(curvedFlightLine([activeDuty.pickup.lat, activeDuty.pickup.lng], [activeDuty.drop.lat, activeDuty.drop.lng]).map(([lat, lng]) => [lat, lng]))
  }, [activeDuty?._id, activeDuty?.pickup?.lat, activeDuty?.pickup?.lng, activeDuty?.drop?.lat, activeDuty?.drop?.lng])

  const aircraftCount = fleet.length
  const availableCount = fleet.filter((item) => item.status === 'available').length
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('dispatch:native-exit-state', { detail: { activeDuty: Boolean(activeDuty) } }))
    return () => window.dispatchEvent(new CustomEvent('dispatch:native-exit-state', { detail: { activeDuty: false } }))
  }, [activeDuty])
  useEffect(() => {
    if (!availableCount) return undefined
    let alive = true
    let screenLock
    const requestLock = async () => {
      if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return
      try {
        screenLock = await navigator.wakeLock.request('screen')
        if (!alive) { await screenLock.release(); return }
        screenLock.addEventListener('release', () => { screenLock = null }, { once: true })
      } catch { /* Screen wake lock is optional and may be unavailable in a WebView. */ }
    }
    requestLock()
    document.addEventListener('visibilitychange', requestLock)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', requestLock)
      screenLock?.release?.().catch?.(() => {})
    }
  }, [availableCount])
  const incomingDuty = incoming
  const inFlightDuties = (dashboard?.activeDuties || []).filter((item) => item?.type === 'air' && item?.status === 'in_transit')
  const quoteCount = quoteSummary.total || 0
  const activeButton = { accepted: 'Crew briefed', en_route_to_pickup: 'Departed', arrived_pickup: 'In flight', patient_onboard: 'In flight', in_transit: 'Landed' }[activeDuty?.status]
  return <main className="dispatch-page operator-page">
    <header className="dispatch-header"><a className="dispatch-logo" href="/"><span className="dispatch-logo-icon operator-logo"><Plane size={18} /></span><b>AirCare</b><small>AIR OPERATOR</small></a><div className="dispatch-header-meta"><NotificationBell /><button className={`sound-enable ${unlocked ? 'enabled' : ''}`} type="button" onClick={unlock}><BellRing size={15} />{unlocked ? 'Alerts on' : 'Enable alerts'}</button><button className="operator-quote-header-alert" title="Open quote requests" type="button" onClick={() => setOperatorTab('quotes')} aria-label={`${quoteCount} quote alerts`}><BellRing size={15} />{quoteCount > 0 && <span>{quoteCount > 99 ? '99+' : quoteCount}</span>}</button><button className="operator-quote-mute" type="button" onClick={() => setQuoteAlertsMuted((value) => !value)} aria-label={quoteAlertsMuted ? 'Unmute quote alerts' : 'Mute quote alerts'} title={quoteAlertsMuted ? 'Unmute quote alerts' : 'Mute quote alerts'}>{quoteAlertsMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}</button><OnlinePill online={availableCount > 0} /><div className="operator-readiness"><button type="button" className="operator-readiness-button" aria-expanded={readinessOpen} onClick={() => setReadinessOpen((value) => !value)}>Receiving requests: {readinessReasons.length === 0 ? 'Yes' : 'No'}</button>{readinessOpen && <div className="operator-readiness-popover"><b>{readinessReasons.length === 0 ? 'Ready to receive air duties' : 'Reasons requests are paused'}</b>{readinessReasons.map((reason) => <p key={reason.code}>{reason.label} · <Link to={reason.href}>Fix</Link></p>)}</div>}</div>{complianceStatus && <Link to="/operator/documents" className={`operator-compliance-chip ${complianceStatus}`}>Compliance: {complianceStatus.replaceAll('_', ' ')}{complianceIssues.length > 0 ? ` · ${complianceIssues.map((item) => item.type.replaceAll('_', ' ')).join(', ')}` : ''}</Link>}{complianceStatus === 'non_compliant' && !readinessReasons.some((reason) => reason.code === 'compliance_block') && <span className="operator-documents-attention">Documents need attention</span>}<span className="operator-company-pill"><Building2 size={15} />{dashboard?.operator?.companyName || 'Operator'}</span></div></header>
    <div className="dispatch-layout operator-layout"><section className="dispatch-map-panel operator-map-panel" aria-label="Air duty map"><DispatchMap duty={activeDuty || incoming} route={route} mode="air" airports={dashboard?.operator?.baseAirports || []} demoLeg={activeDuty} bottomPadding={290} /><div className="map-floating-label"><span className="map-live-dot purple" />{activeDuty?.status === 'in_transit' ? 'DEMO FLIGHT IN PROGRESS' : activeDuty ? 'DEMO FLIGHT ROUTE' : 'OPERATOR BASES'}</div>{activeDuty && <div className="demo-map-eta"><DemoEtaCard leg={activeDuty} route={route} compact /></div>}</section>
      <ErrorBoundary compact><section className="dispatch-panel operator-panel" aria-label="Air operator dashboard">
        <div className="dispatch-panel-heading"><div><p className="dispatch-eyebrow">FLIGHT OPERATIONS</p><h1>{dashboard?.operator?.companyName || 'Operator dashboard'}</h1><p>Aircraft, crew and incoming transfers in one place.</p></div><button className="icon-action" type="button" aria-label="Refresh dashboard" onClick={() => refresh()}><RefreshCw size={16} /></button></div>
        <div className="operator-metrics"><div><span><Plane size={16} /></span><b>{aircraftCount}</b><small>Fleet aircraft</small></div><div><span className="metric-green"><CheckCircle2 size={16} /></span><b>{availableCount}</b><small>Available</small></div><div><span className="metric-violet"><Activity size={16} /></span><b>{activeDuty ? 1 : dashboard?.activeDuties?.length || 0}</b><small>Active duty</small></div><div><span><Users size={16} /></span><b>{fleet.reduce((sum, item) => sum + (item.pilots?.filter((pilot) => pilot.status === 'available').length || 0), 0)}</b><small>Pilots ready</small></div></div>
        <nav className="operator-dashboard-tabs" aria-label="Operator dashboard sections"><button type="button" className={operatorTab === 'operations' ? 'active' : ''} onClick={() => setOperatorTab('operations')}>Operations</button><button type="button" className={operatorTab === 'quotes' ? 'active' : ''} onClick={() => setOperatorTab('quotes')}>Quote requests{quoteCount > 0 && <span className="operator-quote-count">{quoteCount > 99 ? '99+' : quoteCount}</span>}</button><Link to="/operator/positions">Positions</Link><Link to="/operator/documents">Documents{documentAlertCount > 0 && <span className="operator-quote-count">{documentAlertCount}</span>}</Link></nav>
        {operatorTab === 'quotes' ? <OperatorQuoteRequests openQuoteId={quoteOpenId} onOpened={clearQuoteOpenId} onSeen={refreshQuoteSummary} /> : <>
        <section className="operator-fleet-section"><div className="dispatch-section-title"><div><p className="dispatch-eyebrow">AIRCRAFT & CREW</p><h2>Company fleet</h2></div><span className="fleet-total">{aircraftCount} aircraft</span></div>
          {dashboard && !aircraftCount && <p className="operator-no-fleet-message" role="status">This company has no aircraft linked yet, so it cannot accept air duties. Add aircraft to this operator fleet to receive offers.</p>}
          <div className="fleet-table-wrap"><table className="fleet-table"><thead><tr><th>Aircraft</th><th>Base</th><th>Status</th><th>Pilots</th></tr></thead><tbody>{fleet.map((aircraft) => <tr key={aircraft._id}><td><b>{aircraft.tailNumber}</b><small>{aircraft.aircraftType || aircraft.model}</small></td><td>{aircraft.baseAirport?.code || aircraft.baseAirport?.city || '—'}</td><td><StatusBadge status={aircraft.status} />{aircraft.status === 'on_mission' && <small className="operator-flight-progress">Demo flight active</small>}</td><td><div className="pilot-list">{(aircraft.pilots || []).map((pilot) => <span key={pilot._id}><i className={pilot.status === 'available' ? 'pilot-ready' : ''} />{pilot.name}</span>)}</div></td></tr>)}{!fleet.length && <tr><td colSpan="4" className="fleet-empty">No fleet aircraft are linked to this operator.</td></tr>}</tbody></table></div>
          {inFlightDuties.map((flight) => <div className="operator-flight-progress-card" key={flight._id || flight.dutyId}><b>{flight.aircraft?.tailNumber || 'Aircraft'} · In flight</b><DemoEtaCard leg={flight} route={route} compact /></div>)}
        </section>
        <section className="operator-duty-columns"><div className="operator-incoming-list"><div className="dispatch-section-title"><div><p className="dispatch-eyebrow">WAITING RESPONSE</p><h2>Incoming air duties</h2></div><span className="incoming-count">{pending.length}</span></div>{pending.length ? pending.slice(0, 3).map((item) => <button className={`operator-duty-row ${incoming?._id === item._id ? 'selected' : ''}`} key={item._id} type="button" onClick={() => setIncoming(item)}><span className="operator-duty-icon"><Plane size={16} /></span><span><b>{item.pickup?.name || 'Departure'} → {item.drop?.name || 'Arrival'}</b><small>{item.distanceKm ? `${Number(item.distanceKm).toFixed(0)} km` : item.booking?.reference || 'Air transfer'} · {formatMoney(item.fare)}</small></span><ArrowRight size={15} /></button>) : <div className="operator-empty-note">No air duty requests right now <span>Waiting for requests</span></div>}</div>
        <div className="operator-active-panel"><div className="dispatch-section-title"><div><p className="dispatch-eyebrow">FLIGHT STATUS</p><h2>{activeDuty ? 'Active duty' : completedDuty ? 'Completed duty' : 'Active duty'}</h2></div>{activeDuty && <StatusBadge status={activeDuty.status} />}{!activeDuty && completedDuty && <StatusBadge status="completed" />}</div>{activeDuty ? <><DutyStepper duty={activeDuty} labels={operatorSteps} /><FeasibilityDutyLink bookingId={activeDuty.booking?._id || activeDuty.booking} /><DemoEtaCard leg={activeDuty} route={route} compact /><div className="operator-active-route"><span><small>FROM</small><b>{activeDuty.pickup?.name || 'Departure airport'}</b></span><span><small>TO</small><b>{activeDuty.drop?.name || 'Arrival airport'}</b></span></div><div className="operator-active-detail"><span><Plane size={15} />{activeDuty.aircraft?.tailNumber || activeDuty.pilot?.name || 'Crew assigned'}</span><span>{formatMoney(activeDuty.fare)} estimate</span></div><button className="dispatch-primary-button full" type="button" onClick={advanceDuty} disabled={busy}>{busy ? 'Updating…' : activeButton || 'Update flight'}<ArrowRight size={16} /></button></> : completedDuty ? <div className="completion-summary operator-completion-summary"><span><CheckCircle2 size={18} /></span><div><small>FLIGHT COMPLETE</small><b>{completedDuty.pickup?.name || 'Departure'} → {completedDuty.drop?.name || 'Arrival'}</b><span>{completedDuty.aircraft?.tailNumber || 'Aircraft'} · {completedDuty.pilot?.name || 'Crew'} · {formatMoney(completedDuty.fare)} estimate</span><span>Aircraft and pilot are available for the next duty.</span></div><button type="button" aria-label="Dismiss completion summary" onClick={() => setCompletedDuty(null)}>×</button></div> : <div className="operator-no-active"><span><Plane size={18} /></span><b>No active air duty</b><small>Accept an incoming transfer to brief your crew.</small></div>}</div></section>
        {dashboard?.operator && <div className="operator-footer-note"><Wrench size={14} /> Bases: {dashboard.operator.baseAirports?.map((airport) => airport.code).join(' · ') || dashboard.operator.city}</div>}
        </>}
      </section></ErrorBoundary></div>
    {loading && <div className="dispatch-loading"><span className="dispatch-spinner" />Loading operator dashboard…</div>}
    <Toast message={toast?.message} type={toast?.type} onClose={() => setToast(null)} />
    {quoteToast && <aside className="quote-alert-toast" role="status"><span>{quoteToast.message}</span><button type="button" onClick={() => { setOperatorTab('quotes'); setQuoteOpenId(quoteToast.quoteId || ''); setQuoteToast(null) }}>Open</button><button type="button" aria-label="Dismiss quote alert" onClick={() => setQuoteToast(null)}>?</button></aside>}
    {completedDuty && <CompletionModal title="Flight completed" description={`The patient has landed at ${completedDuty.drop?.name || 'the destination airport'}.`} label="Flight completion" onClose={closeCompletion} actions={<button className="completion-action primary" type="button" onClick={closeCompletion}>Back to dashboard</button>}>
      <div className="completion-summary-route"><span>{completedDuty.pickup?.name || 'Departure airport'}</span><ArrowRight size={16} /><span>{completedDuty.drop?.name || 'Arrival airport'}</span></div>
      <div className="completion-summary-grid"><div className="completion-summary-metric"><small>Flight time</small><b>{flightTime(completedDuty)}</b></div><div className="completion-summary-metric"><small>Aircraft</small><b>{completedDuty.aircraft?.tailNumber || 'Aircraft'}</b></div><div className="completion-summary-metric"><small>Pilot</small><b>{completedDuty.pilot?.name || 'Assigned air crew'}</b></div></div>
      <p className="completion-resource-note">The aircraft and pilot are available again.</p>
    </CompletionModal>}
    {incomingDuty && <IncomingDutyOverlay duty={incomingDuty} kind="air" onAccept={acceptOffer} onDecline={declineOffer} onMissed={missedOffer} accepting={busy} acceptDisabled={!aircraftId || !pilotId}>
      <div className="incoming-select-grid"><label>Aircraft<select value={aircraftId} onChange={(event) => { setAircraftId(event.target.value); setPilotId('') }}><option value="">Choose aircraft</option>{selectableAircraft.map((item) => <option key={item._id} value={item._id}>{item.tailNumber} · {item.aircraftType || item.model}{item._id === offeredAircraftId && item.status !== 'available' ? ' · Reserved for offer' : ''}</option>)}</select></label><label>Pilot<select value={pilotId} onChange={(event) => setPilotId(event.target.value)} disabled={!selectedAircraft}><option value="">Choose available pilot</option>{availablePilots.map((pilot) => <option key={pilot._id} value={pilot._id}>{pilot.name} · {pilot.licenseNo}</option>)}</select></label></div>
    </IncomingDutyOverlay>}
  </main>
}
