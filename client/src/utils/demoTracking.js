import { curvedFlightLine } from './geo.js'
import { fromLngLatPair, toLngLatPair } from './coordinates.js'

export const DEMO_GROUND_SECONDS = 25
export const DEMO_FLIGHT_SECONDS = 40
export const DEMO_HANDOVER_SECONDS = 6

const isPoint = (point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lng)
const entries = (leg) => Array.isArray(leg?.timeline) ? leg.timeline : []
const atStatus = (leg, status) => {
  const entry = [...entries(leg)].reverse().find((item) => item?.status === status && item?.at)
  const timestamp = entry ? new Date(entry.at).getTime() : NaN
  return Number.isFinite(timestamp) ? timestamp : null
}
const millis = (now) => now instanceof Date ? now.getTime() : Number.isFinite(now) ? now : Date.now()
const pointPair = (pair, order = 'lnglat') => {
  if (!Array.isArray(pair) || pair.length < 2 || !pair.every(Number.isFinite)) return null
  return order === 'latlng' ? fromLngLatPair(toLngLatPair(pair)) : fromLngLatPair(pair)
}
const haversine = (a, b) => {
  const rad = (v) => v * Math.PI / 180
  const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)))
}
const bearing = (a, b) => {
  const rad = (v) => v * Math.PI / 180; const deg = (v) => v * 180 / Math.PI
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat))
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng))
  return (deg(Math.atan2(y, x)) + 360) % 360
}
function routeFor(leg) {
  const supplied = Array.isArray(leg?.geometry) ? leg.geometry : Array.isArray(leg?.route) ? leg.route : []
  const parsed = supplied.map((pair) => pointPair(pair, leg?.geometryOrder || 'lnglat')).filter(Boolean)
  if (parsed.length > 1) return parsed
  const from = isPoint(leg?.pickup) ? leg.pickup : null
  const to = isPoint(leg?.drop) ? leg.drop : null
  if (!from || !to) return []
  if (leg?.type === 'air') return curvedFlightLine([from.lat, from.lng], [to.lat, to.lng]).map(([lat, lng]) => ({ lat, lng }))
  return [from, to]
}
function cumulativeDistances(points) {
  const values = [0]
  for (let index = 1; index < points.length; index += 1) values.push(values[index - 1] + haversine(points[index - 1], points[index]))
  return values
}
function interpolate(points, ratio) {
  if (!points.length) return null
  if (points.length === 1) return { ...points[0], bearing: 0, segment: 0, segmentProgress: 0 }
  const cumulative = cumulativeDistances(points); const total = cumulative.at(-1) || 0
  const target = total * Math.min(1, Math.max(0, ratio))
  let index = cumulative.findIndex((distance, i) => i < cumulative.length - 1 && target <= cumulative[i + 1])
  if (index < 0) index = points.length - 2
  const segmentLength = cumulative[index + 1] - cumulative[index]
  const segmentProgress = segmentLength ? Math.min(1, Math.max(0, (target - cumulative[index]) / segmentLength)) : 0
  const a = points[index]; const b = points[index + 1]
  return { lat: a.lat + (b.lat - a.lat) * segmentProgress, lng: a.lng + (b.lng - a.lng) * segmentProgress, bearing: bearing(a, b), segment: index, segmentProgress }
}
function elapsedProgress(start, seconds, now) {
  if (!start) return { progress: 0, remainingSeconds: seconds }
  const elapsed = Math.max(0, (now - start) / 1000)
  const progress = Math.min(1, elapsed / seconds)
  return { progress, remainingSeconds: Math.max(0, Math.ceil(seconds - elapsed)) }
}

export function getDemoPosition(leg, now = Date.now()) {
  if (!leg || !isPoint(leg.pickup) || !isPoint(leg.drop)) return null
  const time = millis(now); const geometry = routeFor(leg)
  if (geometry.length < 2) return null
  const status = leg.status || 'pending'
  const done = status === 'completed' || status === 'cancelled'

  if (leg.type === 'air') {
    const start = atStatus(leg, 'in_transit')
    const movement = done ? { progress: 1, remainingSeconds: 0 } : start ? elapsedProgress(start, DEMO_FLIGHT_SECONDS, time) : { progress: 0, remainingSeconds: DEMO_FLIGHT_SECONDS }
    const state = done || movement.progress >= 1 ? 'arrived' : start ? 'moving' : 'waiting'
    const position = interpolate(geometry, movement.progress)
    return { ...position, progress: movement.progress, routeProgress: movement.progress, remainingSeconds: movement.remainingSeconds, state, phase: state === 'arrived' ? 'arrived' : 'flight', statusLine: state === 'arrived' ? 'Arrived' : state === 'moving' && movement.progress >= 0.75 ? 'Landing soon' : state === 'moving' ? 'In flight' : 'Waiting for takeoff', geometry }
  }

  const pickupIndex = geometry.reduce((best, point, index) => haversine(point, leg.pickup) < haversine(geometry[best] || point, leg.pickup) ? index : best, 0)
  const routeDistances = cumulativeDistances(geometry)
  const routeLength = routeDistances.at(-1) || 0
  const pickupProgress = routeLength ? routeDistances[pickupIndex] / routeLength : pickupIndex / Math.max(1, geometry.length - 1)
  const approach = geometry.slice(0, pickupIndex + 1)
  const onward = [leg.pickup, ...geometry.slice(pickupIndex + 1)]
  if (approach.length < 2) approach.unshift(geometry[0])
  if (onward.length < 2) onward.push(leg.drop)

  if (done) {
    const position = interpolate(geometry, 1)
    return { ...position, progress: 1, routeProgress: 1, remainingSeconds: 0, state: 'arrived', phase: 'arrived', statusLine: 'Arrived', geometry }
  }
  const onboardAt = atStatus(leg, 'patient_onboard')
  const enRouteAt = atStatus(leg, 'en_route_to_pickup')
  if (onboardAt || ['patient_onboard', 'in_transit'].includes(status)) {
    const movement = elapsedProgress(onboardAt || atStatus(leg, 'in_transit'), DEMO_GROUND_SECONDS, time)
    const position = interpolate(onward, movement.progress)
    const routeProgress = pickupProgress + (1 - pickupProgress) * movement.progress
    const arrived = status === 'in_transit' && movement.progress >= 1
    return { ...position, progress: movement.progress, routeProgress, remainingSeconds: movement.remainingSeconds, state: arrived ? 'arrived' : movement.progress >= 1 ? 'arrived' : 'moving', phase: 'to_drop', statusLine: movement.progress >= 1 ? 'Arrived' : leg.legIndex === 3 ? 'Patient on board, heading to the hospital' : 'Patient on board, heading to the airport', geometry }
  }
  if (enRouteAt || ['en_route_to_pickup', 'arrived_pickup'].includes(status)) {
    const movement = elapsedProgress(enRouteAt, DEMO_GROUND_SECONDS, time)
    const position = interpolate(approach, movement.progress)
    const routeProgress = pickupProgress * movement.progress
    if (status === 'arrived_pickup') return { ...leg.pickup, bearing: position?.bearing || 0, progress: 0, routeProgress: pickupProgress, remainingSeconds: Math.max(0, DEMO_HANDOVER_SECONDS - Math.floor(Math.max(0, time - (atStatus(leg, 'arrived_pickup') || time)) / 1000)), state: 'waiting', phase: 'handover', statusLine: 'Patient transfer in progress', geometry }
    return { ...position, progress: movement.progress, routeProgress, remainingSeconds: movement.remainingSeconds, state: movement.progress >= 1 ? 'arrived' : 'moving', phase: 'to_pickup', statusLine: 'Driver is on the way to pickup', geometry }
  }
  const position = interpolate(geometry, 0)
  const handoverStart = Number.isFinite(new Date(leg.handoverAt).getTime()) ? new Date(leg.handoverAt).getTime() : atStatus(leg, 'pending') || atStatus(leg, 'accepted')
  const handoverElapsed = handoverStart ? Math.max(0, (time - handoverStart) / 1000) : 0
  return { ...position, progress: 0, routeProgress: 0, remainingSeconds: Math.max(0, Math.ceil(DEMO_HANDOVER_SECONDS - handoverElapsed)), state: 'waiting', phase: 'waiting', statusLine: 'Patient transfer in progress', geometry }
}

export function getJourneyProgress(duties = [], now = Date.now()) {
  const legs = Array.isArray(duties) ? duties.filter(Boolean).sort((a, b) => (a.legIndex || 0) - (b.legIndex || 0)) : []
  if (!legs.length) return 0
  const weights = legs.map((leg) => leg.type === 'air' ? DEMO_FLIGHT_SECONDS : DEMO_GROUND_SECONDS * 2)
  const total = weights.reduce((sum, item) => sum + item, 0) + Math.max(0, legs.length - 1) * DEMO_HANDOVER_SECONDS
  let elapsed = 0
  legs.forEach((leg, index) => {
    if (leg.status === 'completed') elapsed += weights[index]
    else if (!['cancelled', 'unassigned'].includes(leg.status)) {
      const position = getDemoPosition(leg, now)
      const withinLeg = position?.state === 'arrived' ? weights[index] * 0.98 : (position?.routeProgress || 0) * weights[index]
      elapsed += withinLeg
    }
    if (index < legs.length - 1 && (leg.status === 'completed' || leg.status === 'in_transit')) elapsed += DEMO_HANDOVER_SECONDS
  })
  return total ? Math.min(1, Math.max(0, elapsed / total)) : 0
}
