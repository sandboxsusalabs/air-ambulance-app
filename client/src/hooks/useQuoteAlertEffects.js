import { useCallback, useEffect, useRef, useState } from 'react'

let sharedAudioContext = null
function unlockSharedAudio() {
  if (typeof window === 'undefined') return
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  if (!AudioContextClass) return
  try {
    sharedAudioContext ||= new AudioContextClass()
    sharedAudioContext.resume?.().catch?.(() => {})
  } catch { /* Audio may be unavailable in a browser or WebView. */ }
}
if (typeof document !== 'undefined') document.addEventListener('pointerdown', unlockSharedAudio, { once: true, passive: true })

export default function useQuoteAlertEffects(alertCount = 0) {
  const [muted, setMuted] = useState(() => { try { return typeof window !== 'undefined' && window.sessionStorage.getItem('quote-alert-muted') === '1' } catch { return false } })
  const mutedRef = useRef(muted)
  const baseTitleRef = useRef(typeof document === 'undefined' ? '' : document.title)
  const countRef = useRef(alertCount)
  useEffect(() => { mutedRef.current = muted }, [muted])
  useEffect(() => { try { window.sessionStorage.setItem('quote-alert-muted', muted ? '1' : '0') } catch { /* Session storage may be disabled. */ } }, [muted])
  useEffect(() => { countRef.current = Math.max(0, Number(alertCount) || 0) }, [alertCount])

  useEffect(() => {
    let timer
    let showAlert = true
    const updateTitle = () => {
      if (document.visibilityState === 'visible' || !countRef.current) {
        if (timer) window.clearInterval(timer)
        timer = null
        document.title = baseTitleRef.current
        return
      }
      if (timer) return
      timer = window.setInterval(() => {
        const count = countRef.current
        if (!count || document.visibilityState === 'visible') { updateTitle(); return }
        document.title = showAlert ? `(${count}) New quote request` : baseTitleRef.current
        showAlert = !showAlert
      }, 800)
    }
    document.addEventListener('visibilitychange', updateTitle)
    updateTitle()
    return () => {
      document.removeEventListener('visibilitychange', updateTitle)
      if (timer) window.clearInterval(timer)
      document.title = baseTitleRef.current
    }
  }, [alertCount])

  const notify = useCallback((title, body) => {
    if (!mutedRef.current) {
      try {
        const context = sharedAudioContext
        if (context?.state === 'running') {
          const startedAt = context.currentTime
          ;[740, 988].forEach((frequency, index) => {
            const oscillator = context.createOscillator()
            const gain = context.createGain()
            const at = startedAt + index * 0.11
            oscillator.type = 'sine'
            oscillator.frequency.value = frequency
            gain.gain.setValueAtTime(0.0001, at)
            gain.gain.exponentialRampToValueAtTime(0.035, at + 0.015)
            gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12)
            oscillator.connect(gain); gain.connect(context.destination)
            oscillator.start(at); oscillator.stop(at + 0.13)
          })
        }
      } catch { /* Audio is an optional enhancement. */ }
      try {
        if (window.matchMedia?.('(max-width: 767px)').matches) navigator.vibrate?.([90, 55, 90])
      } catch { /* Vibration is unavailable on some devices. */ }
    }
    try {
      if (document.visibilityState === 'hidden' && 'Notification' in window && Notification.permission === 'granted') new Notification(title, { body })
    } catch { /* Browser notifications are optional and only used when permitted. */ }
  }, [])

  return { muted, setMuted, notify }
}
