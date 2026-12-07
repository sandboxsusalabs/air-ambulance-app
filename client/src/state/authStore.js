import { create } from 'zustand'

const AUTH_TOKEN_KEY = 'dispatch_token'
const AUTH_USER_KEY = 'dispatch_user'

function readStoredAuth() {
  try {
    const token = window.localStorage.getItem(AUTH_TOKEN_KEY) || ''
    const user = JSON.parse(window.localStorage.getItem(AUTH_USER_KEY) || 'null')
    return token && user?.role ? { token, user } : { token: '', user: null }
  } catch {
    return { token: '', user: null }
  }
}

export const useAuthStore = create((set) => ({
  ...readStoredAuth(),
  setAuth: (token, user) => {
    try {
      window.localStorage.setItem(AUTH_TOKEN_KEY, token)
      window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user))
    } catch { /* Keep the current WebView session in memory if storage is blocked. */ }
    set({ token, user })
  },
  clearAuth: () => {
    try {
      window.localStorage.removeItem(AUTH_TOKEN_KEY)
      window.localStorage.removeItem(AUTH_USER_KEY)
    } catch { /* The in-memory session is still cleared. */ }
    set({ token: '', user: null })
  },
}))
