import { useEffect, useState } from 'react'
import { Check, Clock3, Copy, Link2, Map, MessageCircle, Share2, ShieldCheck, X } from 'lucide-react'
import api from '../services/api'
import './trackingLinksPanel.css'

const statusLabel = (status) => status === 'active' ? 'Active' : status === 'revoked' ? 'Revoked' : 'Expired'

export default function TrackingLinksPanel({ bookingId }) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState([])
  const [url, setUrl] = useState('')
  const [label, setLabel] = useState('')
  const [hours, setHours] = useState(24)
  const [scope, setScope] = useState('status_eta_map')
  const [showHospitalName, setShowHospitalName] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [confirmRevoke, setConfirmRevoke] = useState('')

  const load = async () => {
    try {
      const { data } = await api.get(`/bookings/${bookingId}/tracking-links`)
      setRows(data.links || [])
    } catch (requestError) {
      setError(requestError.userMessage || 'Could not load your links. Please try again.')
    }
  }

  useEffect(() => { if (open) load() }, [open, bookingId])
  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (event) => { if (event.key === 'Escape' && !busy) setOpen(false) }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, busy])
  useEffect(() => {
    if (!copied) return undefined
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const create = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { data } = await api.post(`/bookings/${bookingId}/tracking-links`, { label, expiresInHours: Number(hours), scope, showHospitalName })
      setUrl(data.url)
      await load()
    } catch (requestError) {
      setError(requestError.response?.status === 409
        ? 'You already have 5 active links for this journey. Revoke one before creating another.'
        : requestError.userMessage || 'Your link could not be created. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (id) => {
    setError('')
    try {
      await api.delete(`/bookings/${bookingId}/tracking-links/${id}`)
      setConfirmRevoke('')
      await load()
    } catch (requestError) {
      setError(requestError.userMessage || 'Could not revoke this link. Please try again.')
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setError('')
    } catch {
      setError('Copy is unavailable in this browser. Select the link to copy it manually.')
    }
  }

  const share = async () => {
    try { await navigator.share({ title: 'Air ambulance journey', url }) }
    catch { /* The user dismissed the system share sheet. */ }
  }

  if (!open) return <button type="button" className="tracking-cancel-link" onClick={() => setOpen(true)}>Share tracking</button>

  return <div className="tracking-share-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setOpen(false) }}>
    <section className="tracking-share-modal" role="dialog" aria-modal="true" aria-labelledby="tracking-share-title">
      <button type="button" className="tracking-share-close" onClick={() => setOpen(false)} aria-label="Close share tracking"><X size={20} /></button>
      <header className="tracking-share-header"><span className="tracking-share-icon"><Link2 size={21} /></span><div><p>JOURNEY SHARING</p><h2 id="tracking-share-title">Share tracking</h2></div></header>
      <p className="tracking-share-safety"><ShieldCheck size={18} /><span>Anyone with this link can see the journey until it expires. Do not post it publicly.</span></p>
      {error && <p className="tracking-share-error" role="alert">{error}</p>}

      {url ? <section className="tracking-share-result" aria-label="Created tracking link">
        <label htmlFor="tracking-share-url">Your shareable link</label>
        <input id="tracking-share-url" className="tracking-share-url" type="text" readOnly value={url} onClick={(event) => event.currentTarget.select()} onFocus={(event) => event.currentTarget.select()} aria-label="Shareable tracking link; tap to select all" />
        <div className="tracking-share-actions">
          <button type="button" className="tracking-share-action primary" onClick={copy}><Copy size={17} />{copied ? 'Copied' : 'Copy link'}</button>
          {typeof navigator !== 'undefined' && navigator.share && <button type="button" className="tracking-share-action" onClick={share}><Share2 size={17} />Share</button>}
          <a className="tracking-share-action whatsapp" href={`https://wa.me/?text=${encodeURIComponent(`Follow this air ambulance journey: ${url}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={17} />WhatsApp</a>
        </div>
        <button type="button" className="tracking-share-another" onClick={() => { setUrl(''); setCopied(false); setError('') }}><Link2 size={16} />Create another link</button>
      </section> : <form className="tracking-share-form" onSubmit={create}>
        <label className="tracking-share-field">Label <span>Optional</span><input maxLength="80" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="For Mom" /></label>
        <fieldset className="tracking-share-fieldset"><legend><Clock3 size={16} /> Link stays active for</legend><div className="tracking-share-choice-row">{[6, 24, 72].map((value) => <button type="button" className={`tracking-share-choice ${Number(hours) === value ? 'selected' : ''}`} aria-pressed={Number(hours) === value} key={value} onClick={() => setHours(value)}>{value} hours</button>)}</div></fieldset>
        <fieldset className="tracking-share-fieldset"><legend><Map size={16} /> What people will see</legend><div className="tracking-share-choice-row view-options"><button type="button" className={`tracking-share-choice ${scope === 'status_eta' ? 'selected' : ''}`} aria-pressed={scope === 'status_eta'} onClick={() => setScope('status_eta')}>Status and ETA only</button><button type="button" className={`tracking-share-choice ${scope === 'status_eta_map' ? 'selected' : ''}`} aria-pressed={scope === 'status_eta_map'} onClick={() => setScope('status_eta_map')}>With map</button></div></fieldset>
        <label className="tracking-share-toggle"><span><b>Show hospital name</b><small>Include the destination hospital on the shared page.</small></span><input type="checkbox" checked={showHospitalName} onChange={(event) => setShowHospitalName(event.target.checked)} /><i aria-hidden="true" /></label>
        <button className="tracking-share-create" type="submit" disabled={busy}><Link2 size={18} />{busy ? 'Creating link…' : 'Create link'}</button>
      </form>}

      <section className="tracking-share-list" aria-labelledby="tracking-share-list-title"><div className="tracking-share-list-heading"><h3 id="tracking-share-list-title">Your links</h3><span>{rows.filter((row) => row.status === 'active').length} / 5 active</span></div>
        {rows.length === 0 ? <p className="tracking-share-empty">Links you create for this journey will appear here.</p> : rows.map((row) => <article className="tracking-share-card" key={row._id}>
          <div className="tracking-share-card-heading"><div><b>{row.label || 'Tracking link'}</b><span>…{row.tokenPrefix}</span></div><span className={`tracking-share-status ${row.status}`}>{statusLabel(row.status)}</span></div>
          <div className="tracking-share-card-meta"><span>Expires {row.expiresAt ? new Date(row.expiresAt).toLocaleString() : '—'}</span><span>Opened {row.accessCount || 0} times</span></div>
          {row.status === 'active' && (confirmRevoke === row._id ? <div className="tracking-share-confirm"><span>Revoke this link now?</span><button type="button" onClick={() => revoke(row._id)}><Check size={16} />Yes, revoke</button><button type="button" onClick={() => setConfirmRevoke('')}><X size={16} />Keep link</button></div> : <button type="button" className="tracking-share-revoke" onClick={() => setConfirmRevoke(row._id)}><X size={16} />Revoke</button>)}
        </article>)}
      </section>
    </section>
  </div>
}
