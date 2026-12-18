import { useEffect, useRef } from 'react'
import { connectDispatchSocket, releaseDispatchSocket } from '../services/dispatchSocket'

export default function useDispatchSocket(handlers) {
  const handlersRef = useRef(handlers)
  useEffect(() => { handlersRef.current = handlers }, [handlers])
  useEffect(() => {
    const socket = connectDispatchSocket()
    const events = ['duty:offer', 'duty:offer_expired', 'duty:updated', 'booking:updated', 'driver:location', 'quote:new', 'quote:updated', 'referral:updated', 'hospital:alert', 'operator:document-expiry', 'feasibility:not_cleared', 'notification:new']
    const listeners = Object.fromEntries(events.map((event) => [event, (payload) => handlersRef.current[event]?.(payload)]))
    for (const event of events) socket.on(event, listeners[event])
    return () => {
      for (const event of events) socket.off(event, listeners[event])
      releaseDispatchSocket(socket)
    }
  }, [])
}
