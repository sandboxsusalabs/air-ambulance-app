import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'


export function isGeolocationAvailable() {
  return Capacitor.isNativePlatform() || (typeof navigator !== 'undefined' && Boolean(navigator.geolocation))
}

export async function getCurrentPosition(options = {}) {
  if (Capacitor.isNativePlatform()) {
    const permission = await Geolocation.requestPermissions()
    if (permission.location !== 'granted' && permission.coarseLocation !== 'granted') {
      throw new Error('Location permission was denied.')
    }
    return Geolocation.getCurrentPosition(options)
  }

  return new Promise((resolve, reject) => {
    if (!isGeolocationAvailable()) {
      reject(new Error('Location is not available in this browser.'))
      return
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, options)
  })
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const rad = (value) => value * Math.PI / 180
  const dLat = rad(lat2 - lat1)
  const dLng = rad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function curvedFlightLine(start, end, steps = 56) {
  const latDelta = end[0] - start[0]
  const lngDelta = end[1] - start[1]
  const length = Math.hypot(latDelta, lngDelta)
  if (length < 0.01) return [start, end]
  const bend = Math.min(length * 0.17, 8)
  const control = [(start[0] + end[0]) / 2 + lngDelta / length * bend, (start[1] + end[1]) / 2 - latDelta / length * bend]
  return Array.from({ length: steps + 1 }, (_, index) => {
    const t = index / steps
    const inverse = 1 - t
    return [inverse ** 2 * start[0] + 2 * inverse * t * control[0] + t ** 2 * end[0], inverse ** 2 * start[1] + 2 * inverse * t * control[1] + t ** 2 * end[1]]
  })
}
