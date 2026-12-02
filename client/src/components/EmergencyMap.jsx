import { useEffect, useMemo, useState } from 'react'
import L from 'leaflet'
import { MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap, ZoomControl } from 'react-leaflet'

const pickupIcon = L.divIcon({ className: 'journey-marker-host', html: '<span class="pickup-pin"><i></i></span>', iconSize: [38, 38], iconAnchor: [19, 19] })
const ambulanceIcon = L.divIcon({ className: 'journey-marker-host', html: '<span class="journey-vehicle-pin">🚑</span>', iconSize: [42, 42], iconAnchor: [21, 21] })
const planeIcon = L.divIcon({ className: 'journey-marker-host', html: '<span class="journey-vehicle-pin plane">✈</span>', iconSize: [42, 42], iconAnchor: [21, 21] })

function hospitalIcon() {
  return L.divIcon({ className: 'journey-marker-host', html: '<span class="journey-hospital-pin">★</span>', iconSize: [40, 48], iconAnchor: [20, 44] })
}

function MapViewport({ origin, destination, stages, highlightedLeg, panelSnap, fleetDrawerOpen }) {
  const map = useMap()
  const routePoints = useMemo(() => highlightedLeg === null
    ? stages.flatMap((stage) => stage.geometry || [])
    : stages[highlightedLeg]?.geometry || [], [stages, highlightedLeg])
  const originLat = origin?.lat
  const originLng = origin?.lng

  useEffect(() => {
    if (routePoints.length > 1) {
      const mobile = window.innerWidth <= 1023
      const viewportHeight = Math.round(window.visualViewport?.height || document.documentElement.clientHeight || window.innerHeight)
      const mobileSnap = fleetDrawerOpen ? .85 : ({ peek: .25, half: .55, full: .9 }[panelSnap] || .55)
      const mobileBottomPadding = Math.round(viewportHeight * mobileSnap)
      const mobileTopPadding = Math.min(170, Math.max(0, viewportHeight - mobileBottomPadding - 48))
      map.flyToBounds(L.latLngBounds(routePoints), {
        paddingTopLeft: mobile ? [20, mobileTopPadding] : [440, 95],
        paddingBottomRight: mobile ? [20, mobileBottomPadding] : [fleetDrawerOpen ? 390 : 35, 35],
        maxZoom: 11,
        duration: .8,
      })
      return
    }
    if (Number.isFinite(originLat) && Number.isFinite(originLng)) map.flyTo([originLat, originLng], 11, { duration: .8 })
  }, [map, originLat, originLng, destination?.lat, destination?.lng, routePoints, panelSnap, fleetDrawerOpen])
  useEffect(() => {
    const firstFrame = window.requestAnimationFrame(() => map.invalidateSize({ pan: false }))
    const resizeTimer = window.setTimeout(() => map.invalidateSize({ pan: false }), 280)
    return () => { window.cancelAnimationFrame(firstFrame); window.clearTimeout(resizeTimer) }
  }, [map, panelSnap, fleetDrawerOpen])
  return null
}

function airportFleetIcon(airport) {
  const available = airport.summary?.available || 0
  const tone = available >= 6 ? 'many' : available > 0 ? 'few' : 'none'
  return L.divIcon({ className: 'journey-marker-host', html: `<span class="fleet-map-marker ${tone}"><i>✈</i><b>${available}</b><small>${airport.code}</small></span>`, iconSize: [54, 58], iconAnchor: [27, 29] })
}

function AnimatedVehicle({ stages, running }) {
  const paths = useMemo(() => stages.map((stage) => {
    const path = stage.geometry || []
    if (path.length <= 12) return path
    return Array.from({ length: 12 }, (_, index) => path[Math.round(index * (path.length - 1) / 11)])
  }), [stages])
  const [position, setPosition] = useState(null)
  const [isPlane, setIsPlane] = useState(false)

  useEffect(() => {
    if (!running) return undefined
    const points = paths.flatMap((path, stageIndex) => path.map((point, pointIndex) => ({ point, stageIndex, pointIndex })))
    if (!points.length) return undefined
    let index = 0
    // eslint-disable-next-line react/set-state-in-effect -- A preview starts at its first route coordinate when playback begins.
    setPosition(points[0].point)
    setIsPlane(stages[points[0].stageIndex]?.type === 'air')
    const timer = window.setInterval(() => {
      index += 1
      if (index >= points.length) { window.clearInterval(timer); return }
      const current = points[index]
      setPosition(current.point)
      setIsPlane(stages[current.stageIndex]?.type === 'air')
    }, 220)
    return () => window.clearInterval(timer)
  }, [paths, stages, running]) // eslint-disable-line react/set-state-in-effect -- Animation state is driven by map preview playback.

  if (!running || !position) return null
  return <Marker position={position} icon={isPlane ? planeIcon : ambulanceIcon} zIndexOffset={1300} interactive={false} />
}

export default function EmergencyMap({ origin, destination, airports, stages = [], selectedLeg, onSelectLeg, onSelectHospital, hospitals = [], previewing, panelSnap, fleetAirports = [], fleetDrawerOpen = false, onSelectAirport }) {
  const center = origin ? [origin.lat, origin.lng] : [22.5937, 78.9629]
  const routeIsActive = stages.length > 0

  return <MapContainer center={center} zoom={origin ? 7 : 5} zoomControl={false} className="emergency-leaflet journey-leaflet" scrollWheelZoom>
    <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap contributors" />
    <ZoomControl position="topright" />
    {fleetAirports.filter((airport) => !(airports || []).some((routeAirport) => routeAirport?._id === airport._id)).map((airport) => {
      const available = airport.summary?.available || 0
      return <Marker key={`fleet-${airport._id}`} position={[airport.lat, airport.lng]} icon={airportFleetIcon(airport)} eventHandlers={{ click: () => onSelectAirport?.(airport) }} zIndexOffset={450}>
        <Tooltip direction="top">{airport.name} · {available} available</Tooltip>
      </Marker>
    })}
    {(airports || []).map((airport, index) => <Marker key={`route-fleet-${airport._id}`} position={[airport.lat, airport.lng]} icon={airportFleetIcon(airport)} eventHandlers={{ click: () => onSelectAirport?.(airport) }} zIndexOffset={700}>
      <Tooltip permanent direction="top" offset={[0, -16]} className="map-short-label">{airport.code} · {index === 0 ? 'DEPART' : 'ARRIVE'}</Tooltip>
    </Marker>)}
    {stages.map((stage, index) => stage.geometry?.length > 1 && <Polyline
      key={`${stage.type}-${index}-${stage.geometry.length}`}
      positions={stage.geometry}
      pathOptions={{
        color: stage.color,
        weight: selectedLeg === null || selectedLeg === index ? (stage.type === 'air' ? 4 : 5) : 3,
        opacity: selectedLeg === null || selectedLeg === index ? .94 : .2,
        dashArray: stage.type === 'air' ? '10 10' : undefined,
        lineCap: 'round', lineJoin: 'round',
      }}
      eventHandlers={{ click: () => onSelectLeg?.(index) }}
    />)}
    {stages.map((stage, index) => stage.type === 'air' && stage.geometry?.length > 1 && <Marker
      key={`flight-plane-${index}`}
      position={stage.geometry[Math.floor(stage.geometry.length / 2)]}
      icon={planeIcon}
      zIndexOffset={1250}
      interactive={false}
    />)}
    {origin && <Marker position={[origin.lat, origin.lng]} icon={pickupIcon} zIndexOffset={1100}>
      <Tooltip permanent direction="top" offset={[0, -13]} className="map-short-label">PICKUP</Tooltip>
      <Popup><b>Patient pickup</b><br />{origin.label || 'Selected pickup location'}</Popup>
    </Marker>}
    {destination && <Marker position={[destination.lat, destination.lng]} icon={hospitalIcon()}>
      <Tooltip permanent direction="top" offset={[0, -14]} className="map-short-label">HOSPITAL</Tooltip>
      <Popup><b>{destination.name}</b><br />{destination.city}{destination.speciality ? ` · ${destination.speciality}` : ''}</Popup>
    </Marker>}
    {!routeIsActive && hospitals.map((hospital) => <Marker key={hospital._id} position={[hospital.lat, hospital.lng]} icon={hospitalIcon()} eventHandlers={{ click: () => onSelectHospital?.(hospital) }}>
      <Popup><b>{hospital.name}</b><br />{hospital.city} · {hospital.speciality}</Popup>
    </Marker>)}
    <AnimatedVehicle stages={stages} running={previewing} />
    <MapViewport origin={origin} destination={destination} stages={stages} highlightedLeg={selectedLeg} panelSnap={panelSnap} fleetDrawerOpen={fleetDrawerOpen} />
  </MapContainer>
}
