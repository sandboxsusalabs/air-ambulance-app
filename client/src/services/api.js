import axios from 'axios'

const api = axios.create({
  baseURL: (import.meta.env.VITE_API_URL || '').replace(/\/+$/, ''),
  timeout: 12000,
  headers: { Accept: 'application/json' },
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const message = error.response?.data?.message
      || (error.code === 'ECONNABORTED' ? 'The request took too long. Please try again.' : 'Could not connect to the care network. Please try again.')
    return Promise.reject(Object.assign(error, { userMessage: message }))
  },
)

export default api
