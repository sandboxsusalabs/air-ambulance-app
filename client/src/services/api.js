import axios from 'axios'
import { useAuthStore } from '../state/authStore'

const isAuthEndpoint = (url = '') => /(?:^|\/)auth\/(?:request-otp|verify-otp)(?:[/?#]|$)/i.test(url)

const api = axios.create({
  baseURL: (import.meta.env.VITE_API_URL || '').replace(/\/+$/, ''),
  timeout: 12000,
  headers: { Accept: 'application/json' },
})

api.interceptors.request.use((config) => {
  try {
    const token = useAuthStore.getState().token || window.localStorage.getItem('dispatch_token')
    if (token) config.headers.Authorization = `Bearer ${token}`
  } catch { /* Storage may be unavailable in embedded browsers. */ }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const config = error.config || {}
    const hasAuthHeader = Boolean(config.headers?.Authorization || config.headers?.authorization)
    if (error.response?.status === 401 && hasAuthHeader && !isAuthEndpoint(config.url)) {
      useAuthStore.getState().clearAuth()
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('dispatch:auth-expired'))
    }
    const message = error.response?.data?.message
      || (error.code === 'ECONNABORTED' ? 'The request took too long. Please try again.' : 'Could not connect to the care network. Please try again.')
    return Promise.reject(Object.assign(error, { userMessage: message }))
  },
)

export default api
