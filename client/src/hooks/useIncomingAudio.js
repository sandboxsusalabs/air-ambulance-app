import { useCallback, useEffect, useRef, useState } from 'react'

export default function useIncomingAudio(active) {
  const context = useRef(null)
  const [unlocked, setUnlocked] = useState(false)
  const unlock = useCallback(() => {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext
      if (AudioContextClass && !context.current) context.current = new AudioContextClass()
      context.current?.resume?.()
      setUnlocked(Boolean(context.current))
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {})
    } catch { setUnlocked(false) }
  }, [])

  useEffect(() => {
    if (!active || !unlocked || !context.current) return undefined
    const ring = () => {
      const audio = context.current
      if (!audio || audio.state !== 'running') return
      const now = audio.currentTime
      for (const [offset, frequency] of [[0, 880], [0.2, 660], [0.56, 880]]) {
        const oscillator = audio.createOscillator()
        const gain = audio.createGain()
        oscillator.type = 'sine'; oscillator.frequency.value = frequency
        gain.gain.setValueAtTime(0.0001, now + offset)
        gain.gain.exponentialRampToValueAtTime(0.16, now + offset + 0.025)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.18)
        oscillator.connect(gain); gain.connect(audio.destination)
        oscillator.start(now + offset); oscillator.stop(now + offset + 0.2)
      }
    }
    ring()
    const timer = window.setInterval(ring, 1500)
    return () => window.clearInterval(timer)
  }, [active, unlocked])

  useEffect(() => () => { if (context.current) context.current.close().catch(() => {}) }, [])
  return { unlock, unlocked }
}
