import { useCallback, useEffect, useState } from 'react'
import { Clock3, RefreshCw } from 'lucide-react'
import api from '../services/api'
import './pickupEta.css'

const labels = { dispatchPreparation: 'Dispatch preparation', aircraftPositioning: 'Aircraft positioning', groundAccess: 'Ground ambulance to pickup', patientToAirport: 'Travel to airport', rampBuffer: 'Ramp buffer' }
const minutes = (value) => `${Math.round(Number(value))} min`
function timeAfter(value, base) { const at = new Date(new Date(base).getTime() + Number(value) * 60000); return at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }
function ago(value, now) { const delta = Math.max(0, Math.floor((now - new Date(value).getTime()) / 60000)); return delta < 1 ? 'Updated just now' : `Updated ${delta} min ago` }

export default function PickupEtaCard({ payload, bookingId, admin = false, quoteId }) {
  const [estimate, setEstimate] = useState(null)
  const [unavailable, setUnavailable] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [now, setNow] = useState(Date.now())
  const payloadKey = JSON.stringify(payload || {})
  const refresh = useCallback(async () => {
    if (!payload && !bookingId) return
    setRefreshing(true)
    try {
      const { data } = admin
        ? await api.get(`/admin/eta/${bookingId}`)
        : await api.post('/eta/estimate', { ...JSON.parse(payloadKey), ...(quoteId ? { quoteId } : {}) })
      setEstimate(data); setUnavailable(false)
    } catch { setEstimate(null); setUnavailable(true) }
    finally { setRefreshing(false); setNow(Date.now()) }
  }, [payloadKey, bookingId, admin, quoteId])
  useEffect(() => { refresh() }, [refresh])
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(timer) }, [])
  if (unavailable) return <p className="pickup-eta-unavailable" role="status">ETA unavailable</p>
  if (!estimate) return <section className="pickup-eta-card pickup-eta-loading" aria-label="Pickup ETA estimate" />
  const pickup = estimate.totals?.earliestPickup
  const wheels = estimate.totals?.earliestWheelsUp
  const groundUnknown = estimate.components?.groundAccess?.value === 'unknown'
  return <section className="pickup-eta-card" aria-label="Pickup ETA estimate">
    <div className="pickup-eta-top"><div><small>ESTIMATED TIMING</small><b>{groundUnknown || pickup?.value === 'unknown' ? 'Unknown, our team will confirm' : `Ambulance reaches you in about ${minutes(pickup?.range?.min)} to ${minutes(pickup?.range?.max)}`}</b><span>{groundUnknown ? estimate.components?.groundAccess?.message || 'An ambulance will be arranged by our team' : wheels?.value === 'unknown' ? 'Earliest take-off time is unknown, our team will confirm' : `Earliest take-off around ${timeAfter(wheels.value, estimate.computedAt)}`}</span></div><Clock3 size={19} /></div>
    <details><summary>Timing breakdown</summary><dl>{Object.entries(estimate.components || {}).map(([key, item]) => <div key={key}><dt>{labels[key] || key}</dt><dd>{item.value === 'unknown' ? 'Unknown, our team will confirm' : `${minutes(item.value)}${item.range ? ` (${minutes(item.range.min)}–${minutes(item.range.max)})` : ''}`}<small>{item.source || 'estimate'}{item.message ? ` · ${item.message}` : ''}</small></dd></div>)}</dl>{estimate.assumptions?.length > 0 && <ul className="pickup-eta-assumptions">{estimate.assumptions.map((item) => <li key={item}>{item}</li>)}</ul>}</details>
    <footer><span>{ago(estimate.computedAt, now)}</span><button type="button" onClick={refresh} disabled={refreshing}><RefreshCw size={14} />{refreshing ? 'Updating' : 'Refresh'}</button></footer><p className="pickup-eta-disclaimer">{estimate.disclaimer}</p>
    {admin && estimate.internal && <details className="pickup-eta-internal"><summary>Internal inputs</summary><pre>{JSON.stringify(estimate.internal, null, 2)}</pre></details>}
  </section>
}
