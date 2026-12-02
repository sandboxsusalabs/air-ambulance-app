import api from './api'

export async function getAirports() {
  const { data } = await api.get('/airports')
  return data.airports || []
}
