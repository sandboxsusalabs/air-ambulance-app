import assert from 'node:assert/strict'
import { getDemoPosition, getJourneyProgress, DEMO_GROUND_SECONDS, DEMO_FLIGHT_SECONDS } from '../client/src/utils/demoTracking.js'

const now = Date.now()
const ground = {
  _id: 'ground-1', legIndex: 1, type: 'ground', status: 'en_route_to_pickup',
  pickup: { lat: 0, lng: 0 }, drop: { lat: 0, lng: 1 }, geometryOrder: 'lnglat',
  geometry: [[-1, 0], [0, 0], [1, 0]],
  timeline: [{ status: 'en_route_to_pickup', at: new Date(now - DEMO_GROUND_SECONDS * 500).toISOString() }],
}
const approach = getDemoPosition(ground, now)
assert.equal(approach.state, 'moving')
assert.ok(Math.abs(approach.progress - 0.5) < 0.02)
assert.ok(approach.lng < ground.pickup.lng)

const onboard = { ...ground, status: 'patient_onboard', timeline: [{ status: 'patient_onboard', at: new Date(now - DEMO_GROUND_SECONDS * 500).toISOString() }] }
const hospitalRun = getDemoPosition(onboard, now)
assert.equal(hospitalRun.state, 'moving')
assert.ok(Math.abs(hospitalRun.progress - 0.5) < 0.02)
assert.ok(hospitalRun.lng > onboard.pickup.lng)

const flight = { ...ground, _id: 'air-2', type: 'air', status: 'in_transit', timeline: [{ status: 'in_transit', at: new Date(now - DEMO_FLIGHT_SECONDS * 500).toISOString() }] }
const flightPosition = getDemoPosition(flight, now)
assert.equal(flightPosition.state, 'moving')
assert.ok(Math.abs(flightPosition.progress - 0.5) < 0.02)
assert.ok(Number.isFinite(flightPosition.bearing))

const complete = getDemoPosition({ ...onboard, status: 'completed' }, now)
assert.equal(complete.state, 'arrived')
assert.equal(complete.progress, 1)
assert.ok(getJourneyProgress([ground, flight, onboard], now) >= 0 && getJourneyProgress([ground, flight, onboard], now) <= 1)
assert.equal(getDemoPosition(null, now), null)
console.log('Demo tracking helper passed: approach, ground transfer, flight, completion, journey bounds, and null safety.')
