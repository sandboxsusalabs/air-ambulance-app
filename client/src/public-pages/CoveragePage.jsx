import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../services/api'
import PublicLayout from './PublicLayout'
import content from './publicContent'

function groups(rows) {
  return [...rows.reduce((map, row) => {
    const state = row.state || content.coverage.stateOther
    map.set(state, [...(map.get(state) || []), row])
    return map
  }, new Map())].sort(([a], [b]) => a.localeCompare(b))
}

export default function CoveragePage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const [MapComponent, setMapComponent] = useState(null)
  const [mapError, setMapError] = useState(false)
  const load = useCallback(async () => {
    setError(false)
    try { const { data: result } = await api.get('/public/coverage'); setData(result) } catch { setError(true) }
  }, [])
  useEffect(() => { load() }, [load])
  const loadMap = async () => {
    setMapError(false)
    try { const module = await import('./CoverageMap.jsx'); setMapComponent(() => module.default) } catch { setMapError(true) }
  }
  useEffect(() => { loadMap() }, [])
  const airportGroups = groups(data?.airports || [])
  const cityGroups = groups(data?.hospitalCities || [])
  return <PublicLayout path="/coverage">
    <main id="public-main" className="public-main">
      <section className="public-hero"><p className="public-eyebrow">{content.coverage.eyebrow}</p><h1>{content.coverage.title}</h1><p className="public-lead">{content.coverage.intro}</p></section>
      {error && <div className="public-load-error" role="status"><p>{content.coverage.error}</p><button className="public-secondary-button" onClick={load}>{content.coverage.retry}</button></div>}
      <section className="coverage-map-section"><div className="public-section-heading"><div><p className="public-eyebrow">{content.coverage.locationsEyebrow}</p><h2>{content.coverage.mapTitle}</h2></div>{!MapComponent && <button className="public-secondary-button" onClick={loadMap}>{content.coverage.loadMap}</button>}</div>
        {MapComponent ? <MapComponent airports={data?.airports || []}/> : <div className="coverage-map-placeholder"><span aria-hidden="true">⌖</span><p>{content.coverage.mapOptional}</p></div>}
        {mapError && <p role="status">{content.coverage.mapFailure}</p>}
      </section>
      <p className="coverage-generated">{content.coverage.generated}: {data?.generatedAt ? new Date(data.generatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</p>
      <div className="coverage-lists">
        <section className="public-section"><h2>{content.coverage.airportsTitle}</h2>{airportGroups.length ? airportGroups.map(([state, rows]) => <div className="coverage-state" key={state}><h3>{state}</h3><ul>{rows.map((item) => <li key={`${item.code}-${item.city}`}><b>{item.code}</b><span>{item.name}</span><small>{item.city}</small></li>)}</ul></div>) : <p>{error ? content.coverage.error : content.coverage.emptyAirports}</p>}</section>
        <section className="public-section"><h2>{content.coverage.citiesTitle}</h2>{cityGroups.length ? cityGroups.map(([state, rows]) => <div className="coverage-state" key={state}><h3>{state}</h3><ul>{rows.map((item) => <li key={`${item.city}-${state}`}><b>{item.city}</b><span>{state}</span></li>)}</ul></div>) : <p>{error ? content.coverage.error : content.coverage.emptyCities}</p>}</section>
      </div>
      <section className="public-cta"><div><h2>{content.coverage.notListedTitle}</h2><p>{content.coverage.notListed}</p></div><Link className="public-request-button" to="/">{content.shared.request}</Link></section>
    </main>
  </PublicLayout>
}
