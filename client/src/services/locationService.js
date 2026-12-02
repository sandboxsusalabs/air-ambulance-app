import axios from 'axios'

const nominatim = axios.create({
  baseURL: 'https://nominatim.openstreetmap.org',
  timeout: 10000,
  headers: { 'Accept-Language': 'en' },
})

export async function searchLocations(query) {
  const { data } = await nominatim.get('/search', {
    params: { q: query, format: 'jsonv2', addressdetails: 1, limit: 5, countrycodes: 'in' },
  })
  return data.map((place) => ({
    label: place.display_name,
    shortLabel: [place.name, place.address?.city || place.address?.town || place.address?.state_district || place.address?.state]
      .filter(Boolean).filter((value, index, list) => list.indexOf(value) === index).slice(0, 2).join(', '),
    city: place.address?.city || place.address?.town || place.address?.village || place.address?.state_district || '',
    lat: Number(place.lat),
    lng: Number(place.lon),
  }))
}

export async function reverseLocation(lat, lng) {
  const { data } = await nominatim.get('/reverse', { params: { lat, lon: lng, format: 'jsonv2' } })
  return data.name || data.address?.city || data.address?.town || data.display_name?.split(',').slice(0, 2).join(',') || 'Current location'
}
