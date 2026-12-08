import { useEffect, useMemo, useState } from 'react'
import { Activity, Plane, Users, Wrench, X } from 'lucide-react'
import api from '../services/api'

const statusText = { available: 'Available', on_mission: 'On mission', returning: 'Returning', maintenance: 'Maintenance' }
const statusClass = { available: 'available', on_mission: 'mission', returning: 'returning', maintenance: 'maintenance' }

export default function FleetAvailabilityPanel({ airport, onClose, onSelectAircraft }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('All')
  const [typeFilter, setTypeFilter] = useState('All')
  useEffect(() => {
    let active = true
    api.get(`/airports/${airport._id}/fleet`).then(({ data: result }) => { if (active) setData(result) })
      .catch((requestError) => { if (active) setError(requestError.userMessage || 'Fleet availability could not be loaded.') })
    return () => { active = false }
  }, [airport._id])
  const types = useMemo(() => [...new Set((data?.aircraft || []).map((item) => item.aircraftType))], [data])
  const aircraft = (data?.aircraft || []).filter((item) => (filter === 'All' || item.status === (filter === 'Available' ? 'available' : 'on_mission')) && (typeFilter === 'All' || item.aircraftType === typeFilter))
  const summary = data?.summary
  return <aside className="fleet-panel" aria-label="Fleet Availability">
    <header className="fleet-panel-header"><div><span className="fleet-eyebrow"><Activity size={13} /> DEMO FLEET DATA</span><h2>Fleet Availability</h2><p>{airport.name} <b>({airport.code})</b></p></div><button type="button" className="fleet-close" onClick={onClose} aria-label="Close fleet panel"><X size={20} /></button></header>
    {summary && <div className="fleet-summary"><b>{summary.total} aircraft</b><span>{summary.available} available</span><span>{summary.onMission} on mission</span><span>{summary.returning} returning</span><span>{summary.maintenance} maintenance</span></div>}
    <div className="fleet-filters"><div>{['All', 'Available', 'On mission'].map((value) => <button key={value} type="button" className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>{value}</button>)}</div><select aria-label="Filter by aircraft type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option>All</option>{types.map((type) => <option key={type}>{type}</option>)}</select></div>
    {error ? <div className="fleet-message error">{error}</div> : !data ? <div className="fleet-skeleton"><i /><i /><i /></div> : !aircraft.length ? <div className="fleet-message">No aircraft match these filters.</div> : <div className="fleet-aircraft-list">{aircraft.map((item) => <article className="fleet-aircraft-card" key={item._id}>
      <div className="fleet-card-top"><span className="fleet-plane-icon"><Plane size={18} /></span><span><b>{item.tailNumber}</b><small>{item.model}</small></span><em className={`fleet-status ${statusClass[item.status]}`}>{statusText[item.status]}</em></div>
      <p className="fleet-operator-label">Operated by {item.operator?.companyName || 'Independent operator'}</p>
      <p className="fleet-aircraft-type">{item.aircraftType} <span>·</span> {item.capacity} patient capacity</p>
      <div className="fleet-card-meta"><span><Users size={14} /> {item.staff?.doctors || 0} doctors · {item.staff?.paramedics || 0} paramedics · {item.staff?.nurses || 0} nurses</span><span><Wrench size={14} /> {item.cruiseSpeed} km/h</span></div>
      <div className="fleet-equipment">{(item.equipment || []).slice(0, 4).map((chip) => <small key={chip}>{chip}</small>)}</div>
      {(item.status === 'on_mission' || item.status === 'returning') && item.currentRoute?.from && <p className="fleet-route">Flying {item.currentRoute.from.code} → {item.currentRoute.to?.code || '—'} · ETA {item.eta} min</p>}
      {item.status === 'available' && <button type="button" className="fleet-select" onClick={() => onSelectAircraft(item, airport)}>Select this aircraft</button>}
    </article>)}</div>}
    <p className="fleet-demo-note">Sample fleet data for demonstration. Availability and pricing are estimates.</p>
  </aside>
}
