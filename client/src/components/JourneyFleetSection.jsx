import { useEffect, useState } from 'react'
import { Check, Users, X } from 'lucide-react'
import api from '../services/api'
import './JourneyFleetSection.css'
import './JourneyFleetDetails.css'

const money = (value) => `₹${Math.round(value || 0).toLocaleString('en-IN')}`
const staffLabel = (staff = {}) => ['doctors', 'paramedics', 'nurses'].filter((role) => staff[role] > 0).map((role) => `${staff[role]} ${role}`).join(' · ') || 'Crew details unavailable'

export default function JourneyFleetSection({ airport, departureAirport, selectedId, previewId, onPreview, onSelect, onClose, nearestAlternative, onSwitchAirport, sectionRef, refreshKey = 0, message = '' }) {
  const [data, setData] = useState(null)
  const [filter, setFilter] = useState('available')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const [aircraftType, setAircraftType] = useState('')

  useEffect(() => {
    if (!airport?._id) return
    let active = true
    // eslint-disable-next-line react/set-state-in-effect -- Start the request by exposing its loading state.
    setLoading(true)
    setError('')
    api.get(`/airports/${airport._id}/fleet`).then(({ data: result }) => { if (active) setData(result) })
      .catch((failure) => { if (active) setError(failure.userMessage || 'Fleet availability could not be loaded.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [airport?._id, refreshKey, retry])

  const types = [...new Set((data?.aircraft || []).map((item) => item.aircraftType).filter(Boolean))].sort()
  const rows = (data?.aircraft || []).filter((item) => (filter === 'all' || (filter === 'mission' ? item.status === 'on_mission' : item.status === 'available')) && (!aircraftType || item.aircraftType === aircraftType))
  const summary = data?.summary || airport?.summary || { total: 0, available: 0, onMission: 0, returning: 0, maintenance: 0 }
  const isDeparture = airport?._id === departureAirport?._id

  return <section className="journey-fleet-section" ref={sectionRef} aria-label="Fleet availability">
    <div className="journey-fleet-head"><div><span className="journey-eyebrow">FLEET AVAILABILITY</span><h2>Air ambulances at {airport?.name || 'departure airport'} <small>{airport?.code}</small></h2><p>{summary.total} aircraft - {summary.available} available - {summary.onMission} on mission - {summary.returning} returning - {summary.maintenance} maintenance</p></div><button className="journey-fleet-close" type="button" aria-label="Close fleet availability" onClick={onClose}><X size={18} /></button></div>
    {message && <p className="journey-fleet-message" role="status">{message}</p>}
    {!isDeparture && <div className="journey-fleet-browse-note"><span>Browse only. Departure airport is {departureAirport?.name} ({departureAirport?.code}).</span>{summary.available > 0 && <button type="button" onClick={() => onSwitchAirport?.(airport)}>Use this airport as departure</button>}</div>}
    <div className="journey-fleet-filterbar"><div className="journey-fleet-tabs"><button type="button" className={filter === 'available' ? 'active' : ''} onClick={() => setFilter('available')}>Available ({summary.available})</button><button type="button" className={filter === 'mission' ? 'active' : ''} onClick={() => setFilter('mission')}>On mission ({summary.onMission})</button><button type="button" className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All ({summary.total})</button></div><select aria-label="Filter aircraft type" value={aircraftType} onChange={(event) => setAircraftType(event.target.value)}><option value="">All types</option>{types.map((type) => <option key={type} value={type}>{type}</option>)}</select></div>
    {loading ? <div className="journey-fleet-cards" aria-label="Loading aircraft">{[0, 1].map((item) => <div className="journey-fleet-skeleton" key={item} />)}</div>
      : error ? <div className="journey-fleet-empty" role="alert">{error} <button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>
        : rows.length === 0 ? <div className="journey-fleet-empty">{filter === 'available' && summary.available === 0 && nearestAlternative ? <>No aircraft available here. Nearest alternative: {nearestAlternative.name} ({nearestAlternative.code}), {Math.round(nearestAlternative.distanceKm)} km away.<button type="button" onClick={() => onSwitchAirport?.(nearestAlternative)}>Switch departure airport</button></> : 'No aircraft match this filter.'}</div>
            : <div className="journey-fleet-cards">{rows.map((item) => {
              const available = item.status === 'available'
              const route = item.currentRoute
              const previewing = item._id === previewId
              const staff = item.staff || {}
              const statusReason = item.status === 'on_mission' ? 'Currently on mission' : item.status === 'returning' ? 'Aircraft is returning' : 'Under maintenance'
              return <article key={item._id} className={`journey-fleet-card ${previewing ? 'previewing' : ''} ${item._id === selectedId ? 'selected' : ''} status-${item.status}`} onClick={() => onPreview?.(item)}>
                <div className="journey-fleet-card-top"><b>{item.tailNumber}</b><span className={`journey-fleet-status ${item.status}`}>{item.status.replace('_', ' ')}</span></div>
                <small className="journey-fleet-operator">Operated by {item.operator?.companyName || 'Independent operator'}</small>
                <strong>{item.model}</strong><small>{item.aircraftType}</small>
                <div className="journey-fleet-facts"><span>{item.capacity} patient capacity</span><span><Users size={12} />{staffLabel(staff)}</span><span>{money(item.pricePerKm)}/km</span></div>
                {item._id === selectedId && <span className="journey-fleet-selected-badge"><Check size={12} /> Selected</span>}
                {previewing && <div className="journey-fleet-details">
                  <dl><div><dt>Tail number</dt><dd>{item.tailNumber}</dd></div><div><dt>Model</dt><dd>{item.model}</dd></div><div><dt>Type</dt><dd>{item.aircraftType}</dd></div><div><dt>Status</dt><dd>{item.status.replace('_', ' ')}</dd></div><div><dt>Capacity</dt><dd>{item.capacity} patient{item.capacity === 1 ? '' : 's'}</dd></div><div><dt>Cruise speed</dt><dd>{item.cruiseSpeed} km/h</dd></div><div><dt>Price per km</dt><dd>{money(item.pricePerKm)}</dd></div><div><dt>Pilot</dt><dd>{item.pilotName || 'Not listed'}</dd></div><div><dt>Doctors</dt><dd>{staff.doctors || 0}</dd></div><div><dt>Paramedics</dt><dd>{staff.paramedics || 0}</dd></div><div><dt>Nurses</dt><dd>{staff.nurses || 0}</dd></div><div><dt>Last serviced</dt><dd>{item.lastServiced ? new Date(item.lastServiced).toLocaleDateString() : 'Not listed'}</dd></div></dl>
                  <b className="journey-fleet-detail-label">Equipment</b><div className="journey-fleet-equipment">{(item.equipment || []).map((tag) => <i key={tag}>{tag}</i>)}</div>
                  <b className="journey-fleet-detail-label">Facilities</b><div className="journey-fleet-equipment">{(item.facilities || []).map((tag) => <i key={tag}>{tag}</i>)}</div>
                  {item.status === 'on_mission' && route && <p className="journey-fleet-route">Flying {route.from?.code} → {route.to?.code}, ETA {item.eta ? `${Math.round(item.eta)} min` : 'in transit'}</p>}
                  {!available && item.status === 'returning' && route && <p className="journey-fleet-route">Returning {route.from?.code} → {route.to?.code}{item.eta ? `, ETA ${Math.round(item.eta)} min` : ''}</p>}
                  {available && isDeparture ? <button type="button" className="journey-fleet-select" onClick={(event) => { event.stopPropagation(); onSelect?.(item) }}>{item._id === selectedId ? <><Check size={14} /> Selected aircraft</> : 'Select this aircraft'}</button> : <button type="button" className="journey-fleet-disabled" disabled>{available ? 'Departure airport only' : statusReason}</button>}
                </div>}
              </article>
            })}</div>}
    <small className="journey-fleet-demo">Fleet, prices and times are demo estimates.</small>
  </section>
}
