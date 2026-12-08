import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Layer, Marker, Source, useMap } from 'react-map-gl/maplibre'
import { Ambulance, MapPin, Plane, LocateFixed, Maximize2 } from 'lucide-react'
import AppMap from '../AppMap'
import ErrorBoundary from '../ErrorBoundary'
import DemoVehicleLayer from './DemoVehicleLayer'
import { toMapCoordinate } from '../mapUtils'
import './demoTracking.css'

const hasCoordinates = (point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lng)
const noAirports = []

function FitDuty({ coordinates }) {
  const { current: map } = useMap()
  useEffect(() => {
    if (!coordinates?.length || !map) return
    const valid = coordinates.filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat))
    if (valid.length === 1) { map.flyTo({ center: valid[0], zoom: 12, duration: 600 }); return }
    if (valid.length < 2) return
    const lngs = valid.map(([lng]) => lng); const lats = valid.map(([, lat]) => lat)
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: { top: 54, bottom: 70, left: 40, right: 40 }, maxZoom: 13, duration: 700 })
  }, [coordinates, map])
  return null
}

export default function DispatchMap({ location, duty, route = [], mode = 'ground', airports = noAirports, className = '', demoLeg = null, bottomPadding }) {
  const [follow, setFollow] = useState(true)
  const mapRef = useRef(null)
  const disableFollow = useCallback(() => setFollow(false), [])
  const safeAirports = useMemo(() => Array.isArray(airports) ? airports.filter((airport) => hasCoordinates(airport)) : [], [airports])
  const points = useMemo(() => {
    const from = hasCoordinates(duty?.pickup) ? [duty.pickup.lng, duty.pickup.lat] : null
    const to = hasCoordinates(duty?.drop) ? [duty.drop.lng, duty.drop.lat] : null
    const current = !demoLeg && hasCoordinates(location) ? [location.lng, location.lat] : null
    const bases = safeAirports.map((airport) => [airport.lng, airport.lat])
    return [current, from, to, ...bases].filter(Boolean)
  }, [safeAirports, duty, location, demoLeg])
  const lineCoordinates = useMemo(() => route.length > 1
    ? route.map(toMapCoordinate)
    : points.length > 1 ? points.slice(-2) : [], [points, route])
  const routeData = useMemo(() => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: lineCoordinates } }), [lineCoordinates])
  const center = [location, duty?.pickup, ...safeAirports].find(hasCoordinates) || { lat: 22.5937, lng: 78.9629 }
  const demoCoordinates = useMemo(() => route.length > 1
    ? route.map(toMapCoordinate).filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat))
    : hasCoordinates(demoLeg?.pickup) && hasCoordinates(demoLeg?.drop) ? [[demoLeg.pickup.lng, demoLeg.pickup.lat], [demoLeg.drop.lng, demoLeg.drop.lat]] : [], [route, demoLeg])
  const effectiveBottomPadding = bottomPadding ?? (typeof window !== 'undefined' && window.innerWidth < 600 ? 255 : 48)
  const showFullRoute = useCallback(() => {
    const map = mapRef.current?.getMap?.()
    if (!map || demoCoordinates.length < 2) return
    const lngs = demoCoordinates.map(([lng]) => lng); const lats = demoCoordinates.map(([, lat]) => lat)
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: { top: 60, bottom: effectiveBottomPadding, left: 55, right: 55 }, maxZoom: 13, duration: 500 })
    setFollow(false)
  }, [demoCoordinates, effectiveBottomPadding])
  return <div className={`dispatch-map ${className}`}>
    <AppMap ref={mapRef} initialViewState={{ longitude: center.lng, latitude: center.lat, zoom: duty || location ? 8 : 5 }}>
      {!demoLeg && <FitDuty coordinates={points} />}
      {!demoLeg && lineCoordinates.length > 1 && <Source id="dispatch-route" type="geojson" data={routeData}><Layer id="dispatch-route-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': mode === 'air' ? '#7754b8' : '#2486bc', 'line-width': 5, 'line-opacity': 0.88, ...(mode === 'air' ? { 'line-dasharray': [2, 2] } : {}) }} /></Source>}
      {!demoLeg && hasCoordinates(location) && <Marker longitude={location.lng} latitude={location.lat} anchor="center"><span className="dispatch-map-pin current"><Ambulance size={17} /></span></Marker>}
      {hasCoordinates(duty?.pickup) && <Marker longitude={duty.pickup.lng} latitude={duty.pickup.lat} anchor="bottom"><span className="dispatch-map-pin pickup"><MapPin size={18} /></span></Marker>}
      {hasCoordinates(duty?.drop) && <Marker longitude={duty.drop.lng} latitude={duty.drop.lat} anchor="bottom"><span className={`dispatch-map-pin drop ${mode}`} >{mode === 'air' ? <Plane size={17} /> : <MapPin size={18} />}</span></Marker>}
      {!duty && safeAirports.map((airport) => <Marker key={airport._id || airport.code} longitude={airport.lng} latitude={airport.lat} anchor="bottom"><span className="dispatch-map-pin drop air" title={airport.name}><Plane size={16} /></span></Marker>)}
      {demoLeg && <ErrorBoundary compact><DemoVehicleLayer leg={demoLeg} route={route} follow={follow} onUserDrag={disableFollow} /></ErrorBoundary>}
    </AppMap>
    {demoLeg && <div className="demo-map-controls"><button type="button" aria-pressed={follow} onClick={() => setFollow((current) => !current)}><LocateFixed size={14} />{follow ? 'Following' : 'Follow vehicle'}</button><button type="button" onClick={showFullRoute}><Maximize2 size={14} />Show full route</button></div>}
  </div>
}
