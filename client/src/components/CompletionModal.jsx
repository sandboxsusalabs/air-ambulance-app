import { useEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'
import './completion.css'

export default function CompletionModal({ title, description, children, actions, onClose, label = 'Completion confirmation' }) {
  const dialogRef = useRef(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined
    const previouslyFocused = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusable = () => [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    window.requestAnimationFrame(() => (dialog.querySelector('[data-modal-initial]') || focusable()[0] || dialog).focus())
    const onKeyDown = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose?.(); return }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) { event.preventDefault(); dialog.focus(); return }
      const first = items[0]; const last = items[items.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      if (previouslyFocused?.isConnected) previouslyFocused.focus()
    }
  }, [onClose])

  return <div className="completion-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose?.() }}>
    <section ref={dialogRef} className="completion-modal" role="dialog" aria-modal="true" aria-label={label} aria-describedby="completion-modal-description" tabIndex={-1}>
      <button className="completion-modal-close" type="button" aria-label="Close" onClick={onClose}><X size={19} /></button>
      <div className="completion-modal-heading"><span className="completion-check"><Check size={35} strokeWidth={3} /></span><div><p className="completion-eyebrow">SERVICE COMPLETE</p><h2>{title}</h2><p id="completion-modal-description">{description}</p></div></div>
      <div className="completion-modal-body">{children}</div>
      <div className="completion-modal-actions">{actions}</div>
    </section>
  </div>
}
