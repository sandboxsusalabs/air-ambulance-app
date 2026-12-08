import { useEffect, useMemo, useState } from 'react'
import { Clock3, Route } from 'lucide-react'
import { DEMO_FLIGHT_SECONDS, DEMO_GROUND_SECONDS, DEMO_HANDOVER_SECONDS, getDemoPosition, getJourneyProgress } from '../../utils/demoTracking'
import './demoTracking.css'

const timeLabel = (seconds) => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`

export default function DemoEtaCard({ leg, duties = [], route = [], compact = false }) {
  const [now, setNow] = useState(0)
  useEffect(() => { setNow(Date.now()); const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer) }, [])
  const previousComplete = duties.find((item) => item?.legIndex === (leg?.legIndex || 0) - 1)?.timeline?.find((item) => item?.status === 'completed')?.at
  const legWithRoute = useMemo(() => ({ ...leg, geometry: route, geometryOrder: 'latlng', handoverAt: previousComplete || undefined }), [leg, route, previousComplete])
  const position = useMemo(() => getDemoPosition(legWithRoute, now), [legWithRoute, now])
  const journey = useMemo(() => {
    if (duties.length) return getJourneyProgress(duties, now)
    if (leg?.booking?.mode === 'air' || Number(leg?.legIndex) > 1) {
      const index = Number(leg?.legIndex) || 1
      const base = index === 1 ? 0 : index === 2 ? DEMO_GROUND_SECONDS * 2 + DEMO_HANDOVER_SECONDS : DEMO_GROUND_SECONDS * 2 + DEMO_FLIGHT_SECONDS + DEMO_HANDOVER_SECONDS * 2
      const weight = leg?.type === 'air' ? DEMO_FLIGHT_SECONDS : DEMO_GROUND_SECONDS * 2
      const total = DEMO_GROUND_SECONDS * 4 + DEMO_FLIGHT_SECONDS + DEMO_HANDOVER_SECONDS * 2
      return Math.min(1, (base + (position?.routeProgress || 0) * weight) / total)
    }
    return position?.routeProgress || 0
  }, [duties, now, position?.routeProgress, leg?.booking?.mode, leg?.legIndex, leg?.type])
  if (!leg || !position) return <div className={`demo-eta-card ${compact ? 'compact' : ''}`}><span className="demo-tracking-badge">DEMO TRACKING</span><b>Waiting for route details</b><small>Simulated movement for demo</small></div>
  const isWaiting = position.state === 'waiting'
  const status = position.statusLine || (position.state === 'arrived' ? 'Arrived' : 'Patient transfer in progress')
  return <section className={`demo-eta-card ${compact ? 'compact' : ''}`} aria-label="Demo journey progress">
    <div className="demo-eta-heading"><span className="demo-tracking-badge">DEMO TRACKING</span><small><Clock3 size={13} />{isWaiting ? 'Transfer in' : position.state === 'arrived' ? 'Arrived' : 'Arriving in'} <b>{timeLabel(position.remainingSeconds)}</b></small></div>
    <b className="demo-eta-status">{status}</b>
    <div className="demo-eta-progress" role="progressbar" aria-label="Current leg progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round((position.progress || 0) * 100)}><i style={{ width: `${Math.round((position.progress || 0) * 100)}%` }} /></div>
    <div className="demo-journey-progress"><span><Route size={13} />Journey {Math.round(journey * 100)}% complete</span><i><b style={{ width: `${Math.round(journey * 100)}%` }} /></i></div>
    <small className="demo-eta-note">Simulated movement for demo</small>
  </section>
}
