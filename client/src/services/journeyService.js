import axios from 'axios'
import api from './api'

const osrm = axios.create({ baseURL: 'https://router.project-osrm.org', timeout: 10000 })

export async function getAircraft(airportId) {
  const { data } = await api.get('/aircraft', { params: airportId ? { airportId } : {} })
  return data.aircraft || []
}

export async function getFleetOverview() {
  const { data } = await api.get('/fleet/overview')
  return data.airports || []
}

export async function calculateJourney(payload) {
  const { data } = await api.post('/journey/calculate', payload)
  return data
}

export async function findNearestAirport(lat, lng) {
  const { data } = await api.get('/airports/nearest', { params: { lat, lng } })
  return data.airport
}

export async function getGroundRoute(origin, destination) {
  const coordinates = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`
  const { data } = await osrm.get(`/route/v1/driving/${coordinates}`, {
    params: { overview: 'full', geometries: 'geojson', steps: false },
  })
  const route = data.routes?.[0]
  if (!route?.geometry?.coordinates?.length
    || !route.geometry.coordinates.every(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat))
    || !Number.isFinite(route.distance) || !Number.isFinite(route.duration)) throw new Error('No valid road route found')
  return {
    geometry: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    distance: route.distance / 1000,
    time: route.duration / 60,
    source: 'osrm',
  }
}
