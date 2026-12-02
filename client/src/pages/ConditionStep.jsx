import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowRight, ChevronDown, Cross, Crosshair, LoaderCircle, MapPin, Search, ShieldCheck } from 'lucide-react'
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet'
import L from 'leaflet'
import { reverseLocation, searchLocations } from '../services/locationService'
import { useFlowStore } from '../state/flowStore'
import FlowStepIndicator from '../components/FlowStepIndicator'
import { getCurrentPosition, isGeolocationAvailable } from '../utils/geo'
import './ConditionStep.css'

const conditions = [
  'Heart attack', 'Cardiac surgery', 'Stroke', 'Brain tumor', 'Kidney transplant',
  'Cancer treatment', 'Accident / Trauma', 'Knee replacement', 'Liver transplant',
  'Neonatal care', 'Spinal injury', 'Critical care',
]
const quickPicks = conditions.slice(0, 8)
const pickupIcon = L.divIcon({ className: 'condition-marker-host', html: '<span class="condition-pickup-marker"><i></i></span>', iconSize: [38, 38], iconAnchor: [19, 19] })

function FocusMap({ point }) {
  const map = useMap()
  const lat = point?.lat
  const lng = point?.lng
  useEffect(() => { if (Number.isFinite(lat) && Number.isFinite(lng)) map.flyTo([lat, lng], 12, { duration: 0.7 }) }, [map, lat, lng])
  return null
}

function PickupAutocomplete({ value, onChange, onSelect, onLocate }) {
  const [open, setOpen] = useState(false)
  const [resultState, setResultState] = useState({ query: '', results: [] })
  const [loading, setLoading] = useState(false)
  const [errorState, setErrorState] = useState({ query: '', message: '' })
  const requestId = useRef(0)
  const query = value.trim()
  const results = resultState.query === query && query.length >= 3 ? resultState.results : []
  const error = errorState.query === query ? errorState.message : ''

  useEffect(() => {
    const id = ++requestId.current
    if (!open || query.length < 3) return undefined
    const timer = window.setTimeout(async () => {
      setLoading(true)
      try {
        const places = await searchLocations(query)
        if (requestId.current === id) setResultState({ query, results: places })
      } catch { if (requestId.current === id) setErrorState({ query, message: 'Location search is temporarily unavailable.' }) }
      finally { if (requestId.current === id) setLoading(false) }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [query, open])
  const showLoading = loading && open && query.length >= 3

  return <div className={`condition-pickup-field ${open ? 'focused' : ''}`}>
    <MapPin size={18} />
    <div className="condition-pickup-input-wrap">
      <label htmlFor="pickup-location">Pickup location</label>
      <input id="pickup-location" value={value} placeholder="Search address, area or city" autoComplete="off"
        onFocus={() => setOpen(true)} onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); if (event.key === 'Enter' && results[0]) { event.preventDefault(); onSelect(results[0]); setOpen(false) } }} />
    </div>
    {showLoading ? <LoaderCircle className="condition-spin" size={18} /> : <button type="button" className="condition-locate" onClick={onLocate} aria-label="Use my current location"><Crosshair size={18} /></button>}
    {open && (results.length > 0 || error) && <div className="condition-location-results" role="listbox">
      {results.map((place) => <button type="button" role="option" key={`${place.lat}-${place.lng}-${place.label}`} onMouseDown={(event) => event.preventDefault()} onClick={() => { onSelect(place); setOpen(false) }}><MapPin size={15} /><span><b>{place.shortLabel || place.label.split(',')[0]}</b><small>{place.label}</small></span></button>)}
      {error && <p>{error}</p>}
    </div>}
  </div>
}

export default function ConditionStep() {
  const condition = useFlowStore((state) => state.condition)
  const pickupLocation = useFlowStore((state) => state.pickupLocation)
  const setCondition = useFlowStore((state) => state.setCondition)
  const setPickupLocation = useFlowStore((state) => state.setPickupLocation)
  const setStep = useFlowStore((state) => state.setStep)
  const [pickupText, setPickupText] = useState(pickupLocation?.label || '')
  const [conditionFocused, setConditionFocused] = useState(false)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [conditionError, setConditionError] = useState('')
  const conditionRef = useRef(null)
  const point = pickupLocation && Number.isFinite(pickupLocation.lat) && Number.isFinite(pickupLocation.lng) ? pickupLocation : null
  const suggestions = useMemo(() => {
    const query = condition.trim().toLowerCase()
    if (!query) return conditions.slice(0, 6)
    return conditions.filter((item) => item.toLowerCase().includes(query)).slice(0, 7)
  }, [condition])

  useEffect(() => {
    if (useFlowStore.getState().pickupLocation || !isGeolocationAvailable()) return undefined
    let active = true
    getCurrentPosition({ enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }).then(async ({ coords }) => {
      if (!active) return
      const next = { lat: coords.latitude, lng: coords.longitude, label: 'Current location', city: '' }
      setPickupLocation(next); setPickupText(next.label)
      try {
        const label = await reverseLocation(next.lat, next.lng)
        if (active) { const updated = { ...next, label }; setPickupLocation(updated); setPickupText(label) }
      } catch { /* Coordinates still locate the pickup even if reverse lookup is unavailable. */ }
    }).catch(() => { if (active) setLocationError('Location access is off. Search for a pickup location instead.') })
    return () => { active = false }
  }, [setPickupLocation])

  const selectCondition = (value) => { setCondition(value); setConditionError(''); setConditionFocused(false) }
  const selectPickup = (place) => {
    const next = { ...place, label: place.label || place.shortLabel || place.name }
    setPickupLocation(next); setPickupText(next.label); setLocationError('')
  }
  const useCurrentLocation = () => {
    if (!isGeolocationAvailable()) { setLocationError('Location is not available in this browser.'); return }
    setLocating(true); setLocationError('')
    getCurrentPosition({ enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }).then(async ({ coords }) => {
      let label = 'Current location'
      try { label = await reverseLocation(coords.latitude, coords.longitude) } catch { /* Coordinates remain usable. */ }
      selectPickup({ lat: coords.latitude, lng: coords.longitude, label, city: '' }); setLocating(false)
    }).catch(() => { setLocationError('Could not get your location. Search for a pickup instead.'); setLocating(false) })
  }
  const submit = (event) => {
    event.preventDefault()
    if (!condition.trim()) { setConditionError('Enter a condition or choose a suggestion.'); conditionRef.current?.focus(); return }
    if (!pickupLocation || !Number.isFinite(pickupLocation.lat) || !Number.isFinite(pickupLocation.lng)) { setLocationError('Choose a pickup location from the search results.'); return }
    setStep('hospitals')
  }

  return <main className="condition-screen">
    <MapContainer center={point ? [point.lat, point.lng] : [22.5937, 78.9629]} zoom={point ? 10 : 5} zoomControl={false} className="condition-map" scrollWheelZoom>
      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap contributors" />
      {point && <Marker position={[point.lat, point.lng]} icon={pickupIcon} />}
      <FocusMap point={point} />
    </MapContainer>
    <div className="condition-map-wash" />
    <FlowStepIndicator active="condition" />
    <section className="condition-card" aria-labelledby="condition-title">
      <div className="condition-brand"><span><Cross size={17} strokeWidth={3} /></span><b>AirAmbulance</b><small>MEDICAL TRANSFER</small></div>
      <div className="condition-card-heading"><span className="condition-eyebrow"><Activity size={14} /> PATIENT NEEDS</span><h1 id="condition-title">What does the patient need?</h1><p>Tell us what care is needed. We’ll find the right hospital for the journey.</p></div>
      <form onSubmit={submit}>
        <div className={`condition-main-input ${conditionFocused ? 'focused' : ''} ${conditionError ? 'invalid' : ''}`}>
          <Search size={20} />
          <input ref={conditionRef} value={condition} placeholder="Illness, treatment or surgery" autoComplete="off"
            onFocus={() => setConditionFocused(true)} onBlur={() => window.setTimeout(() => setConditionFocused(false), 140)}
            onChange={(event) => { setCondition(event.target.value); setConditionError('') }}
            onKeyDown={(event) => { if (event.key === 'Escape') setConditionFocused(false); if (event.key === 'Enter' && suggestions.length) { event.preventDefault(); selectCondition(suggestions[0]) } }} />
          {condition && <button type="button" aria-label="Clear condition" onClick={() => { setCondition(''); conditionRef.current?.focus() }}>×</button>}
          {conditionFocused && suggestions.length > 0 && <div className="condition-suggestions" role="listbox">
            <small>{condition ? 'SUGGESTED CONDITIONS' : 'COMMON CONDITIONS'}</small>
            {suggestions.map((item) => <button type="button" role="option" key={item} onMouseDown={(event) => event.preventDefault()} onClick={() => selectCondition(item)}><Activity size={15} /><span>{item}</span><ChevronDown size={14} className="condition-suggestion-arrow" /></button>)}
          </div>}
        </div>
        {conditionError && <p className="condition-validation">{conditionError}</p>}
        <div className="condition-quick-picks"><span>COMMON NEEDS</span><div>{quickPicks.map((item) => <button type="button" key={item} className={condition === item ? 'selected' : ''} onClick={() => selectCondition(item)}>{item}</button>)}</div></div>
        <PickupAutocomplete value={pickupText} onChange={(value) => { setPickupText(value); setPickupLocation(null); setLocationError('') }} onSelect={selectPickup} onLocate={useCurrentLocation} />
        {(locationError || locating) && <p className={`condition-location-hint ${locationError ? 'error' : ''}`}>{locating ? <><LoaderCircle size={14} className="condition-spin" /> Finding your location…</> : <><MapPin size={14} /> {locationError}</>}</p>}
        {!locationError && !locating && <p className="condition-location-hint muted"><ShieldCheck size={13} /> {pickupLocation ? 'Pickup location selected' : 'Use your current location or search any address'}</p>}
        <button className="condition-submit" type="submit">Find best hospitals <ArrowRight size={18} /></button>
      </form>
      <footer className="condition-card-footer"><span><ShieldCheck size={13} /> No payment required</span><i /><span>Demo estimates</span></footer>
    </section>
    <div className="condition-map-credit">Map data © OpenStreetMap contributors</div>
  </main>
}
