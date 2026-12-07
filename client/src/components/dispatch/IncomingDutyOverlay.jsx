import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowDown, ArrowUpRight, Clock3, Plane, ShieldAlert, X } from 'lucide-react'

const getOffer = (duty) => duty?.offer || [...(duty?.offers || [])].reverse().find((item) => item.outcome === 'pending')
const money = (value) => Number.isFinite(Number(value)) ? `₹${Math.round(Number(value)).toLocaleString('en-IN')}` : 'Estimate pending'

export default function IncomingDutyOverlay({ duty, kind, onAccept, onDecline, onMissed, accepting = false, children, acceptDisabled = false }) {
  const offer = useMemo(() => getOffer(duty), [duty])
  const offerExpiresAt = offer?.expiresAt ? new Date(offer.expiresAt).getTime() : 0
  const [remaining, setRemaining] = useState(0)
  const expiredRef = useRef(false)
  const text = duty?.patientInfo?.emergencyLevel || 'urgent'
  const condition = duty?.patientInfo?.condition || 'Patient transfer'
  const seconds = kind === 'air' ? 60 : 30

  useEffect(() => {
    expiredRef.current = false
    const expiresAt = offerExpiresAt || Date.now() + (kind === 'air' ? 60000 : 30000)
    const tick = () => {
      const next = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
      setRemaining(next)
      if (next === 0 && !expiredRef.current) { expiredRef.current = true; onMissed?.() }
    }
    tick()
    const timer = window.setInterval(tick, 250)
    return () => window.clearInterval(timer)
  }, [duty?._id, kind, offerExpiresAt, onMissed])

  useEffect(() => {
    const title = document.title
    let flash; let vibrate
    const notify = () => {
      if (document.visibilityState !== 'hidden') return
      let show = true
      flash = window.setInterval(() => { document.title = show ? 'INCOMING DUTY!' : title; show = !show }, 700)
      if ('Notification' in window && Notification.permission === 'granted') {
        try { new Notification('Incoming dispatch duty', { body: `${duty?.pickup?.name || 'Pickup'} to ${duty?.drop?.name || 'Drop'}` }) } catch { /* Notifications can be disabled by browser policy. */ }
      }
    }
    notify()
    const onVisibility = () => { if (document.visibilityState === 'visible') { if (flash) clearInterval(flash); document.title = title } else notify() }
    document.addEventListener('visibilitychange', onVisibility)
    if (navigator.vibrate) { navigator.vibrate([280, 140, 280]); vibrate = window.setInterval(() => navigator.vibrate([280, 140, 280]), 1500) }
    return () => { document.removeEventListener('visibilitychange', onVisibility); if (flash) clearInterval(flash); if (vibrate) clearInterval(vibrate); document.title = title; navigator.vibrate?.(0) }
  }, [duty?._id, duty?.pickup?.name, duty?.drop?.name])

  const minutes = Math.floor(remaining / 60)
  const secondsPart = String(remaining % 60).padStart(2, '0')
  const progress = Math.max(0, remaining / seconds)
  return <div className="incoming-backdrop" role="presentation">
    <section className={`incoming-card ${kind === 'air' ? 'air' : 'ground'}`} role="dialog" aria-modal="true" aria-labelledby="incoming-title">
      <button className="incoming-close" type="button" aria-label="Close incoming offer" onClick={onDecline}><X size={18} /></button>
      <div className="incoming-kicker"><span className="incoming-pulse" /> INCOMING {kind === 'air' ? 'AIR' : 'GROUND'} DUTY</div>
      <div className="incoming-summary-row"><div><h2 id="incoming-title">New dispatch offer</h2><p>Review the transfer and respond before it expires.</p></div>
        <div className="countdown-ring" style={{ '--countdown': `${progress * 100}%` }} aria-label={`${remaining} seconds remaining`}><div><b>{minutes}:{secondsPart}</b><small>remaining</small></div></div>
      </div>
      <div className="incoming-route"><div className="incoming-route-point"><span className="route-dot pickup-dot"><ArrowUpRight size={14} /></span><div><small>PICKUP</small><b>{duty?.pickup?.name || 'Pickup location'}</b></div></div><span className="incoming-route-line"><i /></span><div className="incoming-route-point"><span className={`route-dot drop-dot ${kind}`} >{kind === 'air' ? <Plane size={13} /> : <ArrowDown size={14} />}</span><div><small>DROP OFF</small><b>{duty?.drop?.name || 'Destination'}</b></div></div></div>
      <div className="incoming-facts"><div><small>DISTANCE</small><b>{Number.isFinite(Number(duty?.distanceKm)) ? `${Number(duty.distanceKm).toFixed(1)} km` : '—'}</b></div><div><small>ESTIMATED FARE</small><b>{money(duty?.fare)}</b></div><div><small>EMERGENCY</small><b className={`emergency-level ${text}`}>{text}</b></div></div>
      <div className="patient-condition"><span><ShieldAlert size={17} /></span><div><small>PATIENT CONDITION</small><b>{condition}</b>{duty?.patientInfo?.name && <small>{duty.patientInfo.name}{duty.patientInfo.age ? ` · ${duty.patientInfo.age} years` : ''}</small>}</div></div>
      {children}
      <div className="incoming-actions"><button className="incoming-decline" type="button" onClick={onDecline} disabled={accepting}><X size={17} /> Decline</button><button className="incoming-accept" type="button" onClick={onAccept} disabled={accepting || acceptDisabled}><span>{accepting ? 'Confirming…' : 'Accept duty'}</span><Clock3 size={17} /></button></div>
      <div className="incoming-deadline"><AlertTriangle size={13} /> This offer closes in {remaining} seconds</div>
    </section>
  </div>
}
