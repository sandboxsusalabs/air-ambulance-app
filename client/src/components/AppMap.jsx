import { forwardRef, useCallback, useEffect, useRef, useState } from 'react'
import Map, { NavigationControl } from 'react-map-gl/maplibre'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MAP_STYLE_URL } from './mapUtils'

const AppMap = forwardRef(function AppMap({ children, className = '', initialViewState, navigationPosition = 'top-right', attributionControl = true, onClick, ...props }, forwardedRef) {
  const localRef = useRef(null)
  const retryTimer = useRef(null)
  const [styleLoaded, setStyleLoaded] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const setRef = (instance) => {
    localRef.current = instance
    if (typeof forwardedRef === 'function') forwardedRef(instance)
    else if (forwardedRef) forwardedRef.current = instance
  }

  const onLoad = useCallback(() => {
    setStyleLoaded(true)
    setUnavailable(false)
  }, [])
  const onStyleData = useCallback((event) => {
    if (event.target.isStyleLoaded()) {
      setStyleLoaded(true)
      setUnavailable(false)
    }
  }, [])
  const onError = useCallback(() => {
    setUnavailable(true)
  }, [])

  useEffect(() => {
    const map = localRef.current?.getMap()
    if (!map) return undefined
    const resize = () => map.resize()
    const observer = new ResizeObserver(resize)
    observer.observe(map.getContainer())
    window.addEventListener('resize', resize)
    const first = requestAnimationFrame(resize)
    const later = window.setTimeout(resize, 300)
    return () => { observer.disconnect(); window.removeEventListener('resize', resize); cancelAnimationFrame(first); clearTimeout(later) }
  }, [])

  useEffect(() => {
    if (!unavailable) return undefined
    retryTimer.current = window.setInterval(() => {
      const map = localRef.current?.getMap()
      if (!map) return
      setStyleLoaded(false)
      map.setStyle(MAP_STYLE_URL, { diff: false })
    }, 10000)
    return () => { if (retryTimer.current) window.clearInterval(retryTimer.current) }
  }, [unavailable])

  return <div className={`app-map-shell ${className}`}>
    {!styleLoaded && <div className="app-map-skeleton" aria-hidden="true"><i /><i /><i /><span /></div>}
    {unavailable && <div className="app-map-error" role="status">Map tiles unavailable, retrying</div>}
    <Map ref={setRef} mapStyle={MAP_STYLE_URL} initialViewState={initialViewState} className="app-map" onClick={onClick} onLoad={onLoad} onStyleData={onStyleData} onError={onError} attributionControl={attributionControl} touchZoomRotate dragPan {...props}>
      <NavigationControl position={navigationPosition} showCompass={false} />
      {styleLoaded && children}
    </Map>
  </div>
})

export default AppMap
