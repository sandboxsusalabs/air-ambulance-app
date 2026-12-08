import { Check, Copy, ExternalLink, Phone, Radio, ShieldCheck } from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { mapLink } from '../../utils/dispatch'

export function StatusBadge({ status }) {
  const readable = (status || 'available').replaceAll('_', ' ')
  return <span className={`dispatch-status status-${status || 'available'}`}>{readable}</span>
}

export function DutyStepper({ duty, labels }) {
  const sequence = labels.map((step) => step.status)
  const current = Math.max(0, sequence.indexOf(duty?.status))
  return <div className="dispatch-stepper" aria-label="Duty progress">{labels.map((step, index) => <div className={`dispatch-step ${index < current ? 'done' : ''} ${index === current ? 'current' : ''}`} key={step.status}><span>{index < current ? <Check size={13} /> : index + 1}</span><small>{step.label}</small></div>)}</div>
}

export function NavigateLink({ point }) {
  const href = mapLink(point)
  const native = Capacitor.isNativePlatform()
  return <a className="dispatch-secondary-button" href={href} target={native ? undefined : '_blank'} rel={native ? undefined : 'noreferrer'}><ExternalLink size={16} /> Navigate</a>
}

export function ContactControl({ phone }) {
  const copy = async () => { try { await navigator.clipboard.writeText(phone || ''); } catch { /* Clipboard may require HTTPS or a user gesture. */ } }
  return <div className="dispatch-contact"><a className="dispatch-secondary-button dispatch-phone-link" href={`tel:${phone || ''}`}><Phone size={16} /> Call patient</a><div className="dispatch-desktop-phone"><span><Phone size={15} /> {phone || 'No contact number'}</span><button className="dispatch-secondary-button" type="button" onClick={copy}><Copy size={14} /> Copy</button></div></div>
}

export function OnlinePill({ online }) { return <span className={`dispatch-online-pill ${online ? 'is-online' : ''}`}><i />{online ? 'Online' : 'Offline'}</span> }

export function Toast({ message, type = 'info', onClose }) { return message ? <div className={`dispatch-toast toast-${type}`} role="status"><span>{type === 'success' ? <ShieldCheck size={17} /> : <Radio size={17} />}</span><b>{message}</b><button type="button" aria-label="Dismiss notification" onClick={onClose}>×</button></div> : null }
