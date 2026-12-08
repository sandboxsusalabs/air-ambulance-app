import { useEffect, useMemo, useRef, useState } from 'react'
import { Marker } from 'maplibre-gl'
import { useMap } from 'react-map-gl/maplibre'
import { getDemoPosition } from '../../utils/demoTracking'
import { toMapCoordinate } from '../mapUtils'
import './demoTracking.css'

const emptyRoute = []
const feature = (coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } })
const collection = (coordinates) => ({ type: 'FeatureCollection', features: coordinates.length > 1 ? [feature(coordinates)] : [] })
const segmentKm = (a, b) => {
  const radians = (value) => value * Math.PI / 180
  const dLat = radians(b[1] - a[1]); const dLng = radians(b[0] - a[0])
  const part = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a[1])) * Math.cos(radians(b[1])) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(part), Math.sqrt(Math.max(0, 1 - part)))
}
const svg = (air) => air
  ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3.5 10.2c-.8.3-.7 1.4.1 1.6l6.8 1.9 1.9 6.8c.2.8 1.3.9 1.6.1L21 3Z"/><path d="m10.4 13.6 4-4"/></svg>'
  : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5"/><path d="M3 11h18l1 7H2l1-7Z"/><path d="M7 18v2m10-2v2M7 14h2m6 0h2"/><path d="M12 7v4m-2-2h4"/></svg>'
const lineCoordinates = (route, order = 'latlng') => route.map((point) => {
  if (!Array.isArray(point) || point.length < 2) return null
  return order === 'lnglat' ? [point[0], point[1]] : toMapCoordinate(point)
}).filter((point) => point && point.every(Number.isFinite))
const splitLine = (coordinates, progress, position) => {
  if (coordinates.length < 2 || !position) return { traveled: [], remaining: coordinates }
  const distances = [0]
  for (let i = 1; i < coordinates.length; i += 1) distances.push(distances[i - 1] + segmentKm(coordinates[i - 1], coordinates[i]))
  const total = distances.at(-1) || 0
  const pointAt = total * Math.max(0, Math.min(1, progress))
  let index = distances.findIndex((distance, i) => i < distances.length - 1 && pointAt <= distances[i + 1])
  if (index < 0) index = coordinates.length - 2
  const current = [position.lng, position.lat]
  const traveled = [...coordinates.slice(0, index + 1), current]
  const remaining = [current, ...coordinates.slice(Math.min(index + 1, coordinates.length - 1))]
  return { traveled: traveled.length > 1 ? traveled : [], remaining: remaining.length > 1 ? remaining : [] }
}

export default function DemoVehicleLayer({ leg, route = emptyRoute, follow = true, onUserDrag, onPosition, fitRoute = true }) {
  const { current: mapRef } = useMap()
  const currentLeg = leg
  const frameRef = useRef(0)
  const markerRef = useRef(null)
  const callbackRef = useRef(onPosition)
  const dragCallbackRef = useRef(onUserDrag)
  const followRef = useRef(follow)
  const lastCallbackAt = useRef(0)
  const lastFollowAt = useRef(0)
  const legRef = useRef(leg)
  const [geometryCache, setGeometryCache] = useState({ key: '', coordinates: null })
  useEffect(() => { callbackRef.current = onPosition; dragCallbackRef.current = onUserDrag; followRef.current = follow; legRef.current = leg }, [onPosition, onUserDrag, follow, leg])
  const coordinates = useMemo(() => {
    const supplied = lineCoordinates(route, 'latlng')
    if (supplied.length > 1) return supplied
    if (Number.isFinite(leg?.pickup?.lng) && Number.isFinite(leg?.pickup?.lat) && Number.isFinite(leg?.drop?.lng) && Number.isFinite(leg?.drop?.lat)) return [[leg.pickup.lng, leg.pickup.lat], [leg.drop.lng, leg.drop.lat]]
    return []
  }, [route, leg?.pickup?.lat, leg?.pickup?.lng, leg?.drop?.lat, leg?.drop?.lng])
  const cacheKey = String(leg?._id || leg?.legIndex || 'demo')
  const stableCoordinates = geometryCache.key === cacheKey ? geometryCache.coordinates || coordinates : coordinates
  const timelineSignature = (leg?.timeline || []).map((item) => `${item?.status || ''}:${item?.at || ''}`).join('|')
  useEffect(() => {
    if (geometryCache.key !== cacheKey) setGeometryCache({ key: cacheKey, coordinates: coordinates.length > 2 ? coordinates : null })
    else if (!geometryCache.coordinates && coordinates.length > 2) setGeometryCache({ key: cacheKey, coordinates })
  }, [cacheKey, coordinates, geometryCache])
  const ids = useMemo(() => {
    const base = String(leg?._id || leg?.legIndex || 'demo').replace(/[^a-zA-Z0-9_-]/g, '').slice(-18)
    return { traveled: `demo-traveled-${base}`, remaining: `demo-remaining-${base}` }
  }, [leg?._id, leg?.legIndex])

  useEffect(() => {
    const map = mapRef?.getMap?.() || mapRef
    const activeLeg = legRef.current
    if (!map || !activeLeg || stableCoordinates.length < 2) return undefined
    const air = activeLeg.type === 'air'
    const element = document.createElement('div')
    element.className = `demo-vehicle ${air ? 'demo-plane' : 'demo-ambulance'}`
    element.setAttribute('aria-label', air ? 'Simulated aircraft position' : 'Simulated ambulance position')
    element.innerHTML = `<span class="demo-vehicle-pulse"></span><span class="demo-vehicle-icon">${svg(air)}</span>`
    const marker = new Marker({ element, anchor: 'center', rotationAlignment: 'map' }).setLngLat(stableCoordinates[0]).addTo(map)
    markerRef.current = marker
    const ensureLayers = () => {
      if (!map.getSource(ids.traveled)) map.addSource(ids.traveled, { type: 'geojson', data: collection([]) })
      if (!map.getSource(ids.remaining)) map.addSource(ids.remaining, { type: 'geojson', data: collection(stableCoordinates) })
      if (!map.getLayer(ids.remaining)) map.addLayer({ id: ids.remaining, type: 'line', source: ids.remaining, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': air ? '#866bc1' : '#62a5c2', 'line-width': 4, 'line-opacity': 0.3, 'line-dasharray': [1.4, 1.8] } })
      if (!map.getLayer(ids.traveled)) map.addLayer({ id: ids.traveled, type: 'line', source: ids.traveled, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': air ? '#7453af' : '#1686b6', 'line-width': 5, 'line-opacity': 0.96 } })
    }
    const pauseWhenHidden = () => {
      if (document.visibilityState === 'visible') animate()
      else if (frameRef.current) { cancelAnimationFrame(frameRef.current); frameRef.current = 0 }
    }
    const stopFollow = () => dragCallbackRef.current?.()
    let lastReducedPaint = 0
    const paint = (frameTime) => {
      frameRef.current = 0
      if (document.visibilityState !== 'visible') return
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
      if (!reducedMotion || frameTime - lastReducedPaint >= 1000) {
        if (reducedMotion) lastReducedPaint = frameTime
        try {
          ensureLayers()
          const demoLeg = { ...legRef.current, geometry: stableCoordinates, geometryOrder: 'lnglat' }
          const position = getDemoPosition(demoLeg, Date.now())
          if (position && Number.isFinite(position.lat) && Number.isFinite(position.lng)) {
            marker.setLngLat([position.lng, position.lat])
            if (air && Number.isFinite(position.bearing)) marker.setRotation(position.bearing)
            const lines = splitLine(stableCoordinates, position.routeProgress || 0, position)
            map.getSource(ids.traveled)?.setData(collection(lines.traveled))
            map.getSource(ids.remaining)?.setData(collection(lines.remaining))
            if (Date.now() - lastCallbackAt.current >= 1000) { callbackRef.current?.(position); lastCallbackAt.current = Date.now() }
            if (followRef.current && frameTime - lastFollowAt.current >= 750) {
              const center = map.getCenter()
              const delta = Math.abs(center.lng - position.lng) + Math.abs(center.lat - position.lat)
              if (delta > 0.018) { map.easeTo({ center: [position.lng, position.lat], duration: reducedMotion ? 0 : 500, padding: { top: 50, bottom: window.innerWidth < 600 ? 250 : 44, left: 44, right: 44 }, essential: true }); lastFollowAt.current = frameTime }
            }
          }
        } catch { /* A map style reload can briefly remove custom sources. The next frame restores them. */ }
      }
      frameRef.current = requestAnimationFrame(paint)
    }
    const animate = () => {
      if (document.visibilityState !== 'visible' || frameRef.current) return
      frameRef.current = requestAnimationFrame(paint)
    }
    try { ensureLayers() } catch { /* The map may still be completing its initial style load. */ }
    const boundsSignature = stableCoordinates.map(([lng, lat]) => `${lng.toFixed(4)},${lat.toFixed(4)}`).join('|')
    if (fitRoute && boundsSignature && stableCoordinates.length > 1) {
      const lons = stableCoordinates.map(([lng]) => lng); const lats = stableCoordinates.map(([, lat]) => lat)
      map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { top: 55, bottom: window.innerWidth < 600 ? 250 : 55, left: 55, right: 55 }, maxZoom: 13, duration: 350 })
    }
    map.on('dragstart', stopFollow)
    document.addEventListener('visibilitychange', pauseWhenHidden)
    animate()
    return () => {
      document.removeEventListener('visibilitychange', pauseWhenHidden)
      map.off('dragstart', stopFollow)
      if (frameRef.current) { cancelAnimationFrame(frameRef.current); frameRef.current = 0 }
      marker.remove(); markerRef.current = null
      if (map.getLayer(ids.traveled)) map.removeLayer(ids.traveled)
      if (map.getLayer(ids.remaining)) map.removeLayer(ids.remaining)
      if (map.getSource(ids.traveled)) map.removeSource(ids.traveled)
      if (map.getSource(ids.remaining)) map.removeSource(ids.remaining)
    }
  }, [mapRef, cacheKey, currentLeg?.type, currentLeg?.status, timelineSignature, currentLeg?.pickup?.lat, currentLeg?.pickup?.lng, currentLeg?.drop?.lat, currentLeg?.drop?.lng, stableCoordinates, ids, fitRoute])

  return null
}
