import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../services/api'
import { connectDispatchSocket, releaseDispatchSocket } from '../services/dispatchSocket'

let alertAudioContext = null
function unlockAlertAudio() {
  if (typeof window === 'undefined') return
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  if (!AudioContextClass) return
  try { alertAudioContext ||= new AudioContextClass(); alertAudioContext.resume?.().catch?.(() => {}) } catch { /* Audio is optional. */ }
}
if (typeof document !== 'undefined') document.addEventListener('pointerdown', unlockAlertAudio, { once: true, passive: true })

export default function useHospitalAlerts() {
  const [alerts, setAlerts] = useState([])
  const [muted, setMuted] = useState(() => { try { return window.localStorage.getItem('hospital-alert-muted') === '1' } catch { return false } })
  const mutedRef = useRef(muted)
  const notify = useCallback((alert) => {
    const item = { id: alert?.id || alert?._id || `${Date.now()}`, title: alert?.title || 'New hospital update', body: alert?.body || 'You have a new update.' }
    setAlerts((current) => current.some((existing) => String(existing.id) === String(item.id)) ? current : [item, ...current].slice(0, 5))
    if (!mutedRef.current) {
      try {
        if (alertAudioContext?.state === 'running') {
          const tone = alertAudioContext.createOscillator(); const gain = alertAudioContext.createGain()
          tone.frequency.value = 740; gain.gain.value = 0.035; tone.connect(gain); gain.connect(alertAudioContext.destination)
          tone.start(); tone.stop(alertAudioContext.currentTime + 0.12)
        }
      } catch { /* Audio is optional. */ }
    }
  }, [])
  useEffect(() => { mutedRef.current = muted; try { window.localStorage.setItem('hospital-alert-muted', muted ? '1' : '0') } catch { /* Storage is optional. */ } }, [muted])
  useEffect(() => {
    const baseTitle = document.title
    const socket = connectDispatchSocket()
    const onAlert = (payload) => notify(payload)
    socket.on('hospital:alert', onAlert)
    const poll = async () => { try { const { data } = await api.get('/hospital/referrals/alerts'); (data.alerts || []).forEach(onAlert) } catch { /* Socket and polling retry on the next cycle. */ } }
    poll()
    const timer = window.setInterval(poll, 10000)
    return () => { window.clearInterval(timer); socket.off('hospital:alert', onAlert); releaseDispatchSocket(socket); document.title = baseTitle }
  }, [notify])
  useEffect(() => {
    const baseTitle = document.title
    const timer = window.setInterval(() => { document.title = alerts.length && document.visibilityState === 'hidden' ? `(${alerts.length}) Hospital update` : baseTitle }, 900)
    return () => { window.clearInterval(timer); document.title = baseTitle }
  }, [alerts.length])
  const dismiss = (id) => { setAlerts((current) => current.filter((item) => String(item.id) !== String(id))); api.patch(`/hospital/referrals/alerts/${id}/read`).catch(() => {}) }
  return { alerts, muted, setMuted, dismiss }
}
