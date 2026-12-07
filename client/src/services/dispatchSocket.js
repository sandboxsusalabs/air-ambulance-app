import { io } from 'socket.io-client'
import { useAuthStore } from '../state/authStore'

let socket = null
let socketToken = null
let leases = 0
let releaseVersion = 0

export function connectDispatchSocket() {
  const token = useAuthStore.getState().token || ''
  const configuredApi = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')
  const socketUrl = import.meta.env.VITE_SOCKET_URL || configuredApi.replace(/\/api$/i, '') || window.location.origin
  if (socket && socketToken !== token) {
    socket.disconnect()
    socket = null
  }
  if (!socket) {
    socket = io(socketUrl, { autoConnect: false, auth: { token }, transports: ['websocket', 'polling'], tryAllTransports: true, reconnection: true, reconnectionDelayMax: 5000 })
    socketToken = token
    socket.on('connect_error', () => { /* REST polling is the quiet fallback for temporary connection failures. */ })
  } else {
    socket.auth = { token }
  }
  leases += 1
  releaseVersion += 1
  if (!socket.connected && !socket.active) socket.connect()
  return socket
}

export function releaseDispatchSocket(instance) {
  leases = Math.max(0, leases - 1)
  if (leases) return
  const version = ++releaseVersion
  Promise.resolve().then(() => {
    if (!leases && releaseVersion === version && socket === instance) instance.disconnect()
  })
}
