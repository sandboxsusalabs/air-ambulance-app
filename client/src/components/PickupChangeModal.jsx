import { useEffect, useState } from 'react'
import { Marker } from 'react-map-gl/maplibre'
import AppMap from './AppMap'
import api from '../services/api'
import { reverseLocation, searchLocations } from '../services/locationService'
import './pickupChange.css'

export default function PickupChangeModal({ bookingId, pickup, onClose, onSubmitted }) {
  const [point, setPoint] = useState({ lat: Number(pickup?.lat), lng: Number(pickup?.lng), address: pickup?.name || '', note: '' })
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [reason, setReason] = useState('')
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (point.lat && point.lng && point.address) api.post(`/bookings/${bookingId}/pickup-change/preview`, point).then(({ data }) => setPreview(data)).catch(() => setPreview(null)) }, [bookingId, point])
  const search = async () => { try { setResults(await searchLocations(query)) } catch { setError('Address search is unavailable. Move the pin to set the pickup.') } }
  const submit = async (event) => { event.preventDefault(); setBusy(true); setError(''); try { const { data } = await api.post(`/bookings/${bookingId}/pickup-change`, { ...point, reason }); onSubmitted(data.change); onClose() } catch (e) { setError(e.userMessage || 'Could not submit pickup change.') } finally { setBusy(false) } }
  const setCoord = async (lat, lng) => { setPoint((current) => ({ ...current, lat, lng })); try { const address = await reverseLocation(lat, lng); setPoint((current) => ({ ...current, address })) } catch { /* Keep the rider's editable address if reverse geocoding is unavailable. */ } }
  return <div className="pickup-modal-backdrop"><form className="pickup-modal" onSubmit={submit}><button type="button" className="pickup-modal-close" onClick={onClose}>Close</button><h2>Change pickup</h2><div className="pickup-map"><AppMap key={`${point.lat}-${point.lng}`} initialViewState={{ latitude: point.lat, longitude: point.lng, zoom: 12 }}><Marker latitude={point.lat} longitude={point.lng} draggable onDragEnd={(event) => setCoord(event.lngLat.lat, event.lngLat.lng)} /></AppMap></div><label>Search address<div className="pickup-search"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search within India"/><button type="button" onClick={search} disabled={!query.trim()}>Search</button></div></label>{results.map((place) => <button className="pickup-result" type="button" key={`${place.lat}-${place.lng}`} onClick={() => { setPoint((current) => ({ ...current, lat: place.lat, lng: place.lng, address: place.label })); setQuery(place.label); setResults([]) }}>{place.label}</button>)}<label>Pickup address<input required maxLength={300} value={point.address} onChange={(event) => setPoint({ ...point, address: event.target.value })}/></label><label>Access note<input maxLength={500} value={point.note} onChange={(event) => setPoint({ ...point, note: event.target.value })} placeholder="Floor, entrance, landmark"/></label><label>Reason<textarea required minLength={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)}/></label>{preview && <section className="pickup-preview"><b>{preview.distanceMovedKm} km moved</b><span>Distance: {preview.estimatesBefore?.distance} → {preview.estimatesAfter?.distance} km · Time: {preview.estimatesBefore?.time} → {preview.estimatesAfter?.time} min · Ground cost: ₹{preview.estimatesBefore?.groundCost} → ₹{preview.estimatesAfter?.groundCost}</span><span>Nearest departure airport: {preview.airportAfter?.name || 'unavailable'} {preview.airportChanged ? '(changed from ' + (preview.airportBefore?.name || 'unknown') + ')' : '(unchanged)'}{preview.requiresApproval ? ' · Admin approval required; current pickup remains active.' : ''}</span></section>}{error && <p role="alert">{error}</p>}<div><button type="button" onClick={onClose}>Cancel</button><button type="submit" disabled={busy || !point.address || reason.trim().length < 3}>{busy ? 'Sending…' : 'Request pickup change'}</button></div></form></div>
}
