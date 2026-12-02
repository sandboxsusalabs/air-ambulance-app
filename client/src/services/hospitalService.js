import api from './api'

export async function getAllHospitals() {
  const { data } = await api.get('/hospitals')
  return data.hospitals || []
}

export async function searchHospitals({ speciality, treatment, lat, lng }) {
  const { data } = await api.get('/hospitals/search', { params: { speciality, treatment, lat, lng } })
  return data.hospitals || []
}

export async function getHospital(id) {
  const { data } = await api.get(`/hospitals/${id}`)
  return data.hospital
}
