import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import content from './publicContent'

const cityCenter = {
  Delhi: [77.209, 28.614], Mumbai: [72.878, 19.076], Chennai: [80.271, 13.083], Bangalore: [77.595, 12.972],
  Bengaluru: [77.595, 12.972], Hyderabad: [78.486, 17.385], Kolkata: [88.364, 22.573], Pune: [73.856, 18.520],
  Ahmedabad: [72.572, 23.023], Jaipur: [75.787, 26.912], Lucknow: [80.947, 26.847], Kochi: [76.267, 9.932],
  'North Goa': [73.831, 15.490], 'South Goa': [73.827, 15.300], Chandigarh: [76.779, 30.734],
  Varanasi: [82.974, 25.317], Patna: [85.137, 25.594], Bhubaneswar: [85.824, 20.296], Thiruvananthapuram: [76.937, 8.524],
}
export default function CoverageMap({ airports = [] }) {
  const element = useRef(null); const map = useRef(null); const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!element.current) return undefined
    try {
      const instance = new maplibregl.Map({ container: element.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [78.5, 22.5], zoom: 3.8, attributionControl: true })
      map.current = instance; instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
      instance.on('load', () => airports.forEach((airport) => {
        const coords = cityCenter[airport.city]
        if (coords) new maplibregl.Marker({ color: '#267ca5' }).setLngLat(coords).setPopup(new maplibregl.Popup({ offset: 18 }).setText(`${airport.name} · ${airport.city}`)).addTo(instance)
      }))
      instance.on('error', () => setFailed(true))
      return () => { instance.remove(); map.current = null }
    } catch { setFailed(true); return undefined }
  }, [airports])
  return <div className="coverage-map-frame"><div className="coverage-map" ref={element} role="application" aria-label={content.coverage.mapAccessibleName}/>{failed && <p className="coverage-map-fallback" role="status">{content.coverage.mapTileFailure}</p>}</div>
}
