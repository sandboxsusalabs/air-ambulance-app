import { useEffect, useMemo, useState } from 'react'
import { LoaderCircle, MapPin, Search } from 'lucide-react'
import { searchLocations } from '../services/locationService'

export default function JourneySearchField({ label, value, placeholder, localOptions, onChange, onSelect, inputId }) {
  const [open, setOpen] = useState(false)
  const [remoteResult, setRemoteResult] = useState({ query: '', options: [] })
  const [loadingQuery, setLoadingQuery] = useState('')
  const [searchError, setSearchError] = useState({ query: '', message: '' })

  const filtered = useMemo(() => {
    const query = value.trim().toLowerCase()
    const options = query
      ? localOptions.filter((item) => `${item.name} ${item.city || ''} ${item.speciality || ''} ${item.subtitle || ''}`.toLowerCase().includes(query))
      : localOptions
    return options
  }, [localOptions, value])

  useEffect(() => {
    const query = value.trim()
    if (!open || query.length < 3) return undefined
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setLoadingQuery(query)
      try {
        const places = await searchLocations(query)
        if (!cancelled) setRemoteResult({ query, options: places.map((place) => ({ ...place, kind: 'place', name: place.shortLabel || place.label.split(',')[0], city: place.city || '', subtitle: place.label })) })
      } catch {
        if (!cancelled) setSearchError({ query, message: 'Map search is temporarily unavailable. Try a seeded city or hospital.' })
      } finally { if (!cancelled) setLoadingQuery('') }
    }, 420)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [value, open])

  const remoteOptions = remoteResult.query === value.trim() ? remoteResult.options : []
  const visibleError = searchError.query === value.trim() ? searchError.message : ''
  const loading = loadingQuery === value.trim() && Boolean(loadingQuery)

  const groups = [
    { title: 'Hospitals', items: filtered.filter((item) => item.kind === 'hospital').slice(0, 5) },
    { title: 'Cities', items: filtered.filter((item) => item.kind === 'city').slice(0, 5) },
    { title: 'OpenStreetMap places', items: remoteOptions },
  ].filter((group) => group.items.length > 0)

  return <div className={`journey-search-field ${open ? 'focused' : ''}`}>
    <span className={`journey-field-dot ${label === 'From' ? 'pickup' : 'destination'}`}>{label === 'From' ? <i /> : <MapPin size={14} />}</span>
    <label className="journey-field-label" htmlFor={inputId}>{label}</label>
    <input
      id={inputId}
      value={value}
      placeholder={placeholder}
      autoComplete="off"
      onFocus={() => setOpen(true)}
      onBlur={() => window.setTimeout(() => setOpen(false), 140)}
      onChange={(event) => { onChange(event.target.value); setOpen(true) }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false)
        if (event.key === 'Enter' && groups[0]?.items[0]) { event.preventDefault(); onSelect(groups[0].items[0]); setOpen(false) }
      }}
      aria-label={`${label} location`}
      aria-expanded={open && groups.length > 0}
    />
    {loading ? <LoaderCircle className="journey-search-spinner" size={17} /> : <Search size={16} className="journey-search-icon" />}
    {open && <div className="journey-suggestions" role="listbox">
      {groups.map((group) => <div className="journey-suggestion-group" key={group.title}>
        <small>{group.title}</small>
        {group.items.map((item) => <button type="button" role="option" className="journey-suggestion" key={`${item.kind}-${item._id || item.name}-${item.lat}`} onMouseDown={(event) => event.preventDefault()} onClick={() => { onSelect(item); setOpen(false) }}>
          <span className={`journey-suggestion-icon ${item.kind}`}>{item.kind === 'hospital' ? '✚' : <MapPin size={15} />}</span>
          <span className="journey-suggestion-copy"><b>{item.name}</b><em>{item.subtitle || [item.city, item.speciality].filter(Boolean).join(' · ') || item.label}</em></span>
          {item.kind === 'hospital' && <span className="journey-suggestion-rating">★ {item.rating ? Number(item.rating).toFixed(1) : '—'}</span>}
        </button>)}
      </div>)}
      {!groups.length && !visibleError && <div className="journey-suggestion-empty">Search a hospital or city in India</div>}
      {visibleError && <div className="journey-suggestion-empty">{visibleError}</div>}
    </div>}
  </div>
}
