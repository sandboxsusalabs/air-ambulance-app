import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, Pencil, X } from 'lucide-react'
import api from '../services/api'

function asLocalInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

function countdown(value, now) {
  const ms = new Date(value).getTime() - now
  if (!Number.isFinite(ms)) return 'Time unavailable'
  if (ms <= 0) return 'Dispatch is starting'
  const hoursTotal = Math.floor(ms / 3_600_000)
  const days = Math.floor(hoursTotal / 24)
  const hours = hoursTotal % 24
  const minutes = Math.floor((ms % 3_600_000) / 60_000)
  return days ? `in ${days} days ${hours} hr` : hours ? `in ${hours} hr ${minutes} min` : `in ${minutes} min`
}

function inputBounds(now) {
  const format = (time) => { const date = new Date(time); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16) }
  return { min: format(now + 2 * 60 * 60_000), max: format(now + 30 * 24 * 60 * 60_000) }
}

export default function ScheduledBookingCard({ booking, leadMinutes = 60, toolsEnabled = false, onChanged, compact = false }) {
  const [now, setNow] = useState(() => Date.now())
  const [editing, setEditing] = useState(false)
  const [scheduledFor, setScheduledFor] = useState(asLocalInput(booking?.scheduledFor))
  const [cancelOpen, setCancelOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dispatchAt = new Date(new Date(booking?.scheduledFor || 0).getTime() - leadMinutes * 60_000)
  const editable = booking?.type === 'scheduled' && booking?.overallStatus === 'scheduled'
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer) }, [])
  const bounds = inputBounds(now)

  const updateTime = async () => {
    setBusy(true); setError('')
    try {
      const timestamp = new Date(scheduledFor).getTime()
      if (!Number.isFinite(timestamp) || timestamp < Date.now() + 2 * 60 * 60_000 || timestamp > Date.now() + 30 * 24 * 60 * 60_000) { setError('Choose a time at least 2 hours and no more than 30 days from now.'); return }
      await api.patch(`/bookings/${booking._id}/schedule`, { scheduledFor: new Date(scheduledFor).toISOString() })
      setEditing(false); onChanged?.()
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not update the pickup time.') }
    finally { setBusy(false) }
  }
  const cancel = async (event) => {
    event.preventDefault(); if (reason.trim().length < 3) { setError('Please add a short cancellation reason.'); return }; setBusy(true); setError('')
    try { await api.post(`/bookings/${booking._id}/cancel`, { reason }); setCancelOpen(false); onChanged?.() }
    catch (requestError) { setError(requestError.response?.data?.message || 'Could not cancel this booking.') }
    finally { setBusy(false) }
  }
  const dispatchNow = async () => {
    setBusy(true); setError('')
    try { await api.post(`/bookings/${booking._id}/dispatch-now`); onChanged?.() }
    catch (requestError) { setError(requestError.response?.data?.message || 'Could not start dispatch.') }
    finally { setBusy(false) }
  }
  return <section className={`scheduled-card${compact ? ' compact' : ''}`} aria-label="Scheduled booking">
    <div className="scheduled-card-heading"><span><CalendarClock size={17} />Scheduled</span><b>{booking?.scheduledFor ? new Date(booking.scheduledFor).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Time unavailable'}</b></div>
    <div className="scheduled-card-route"><span><small>PICKUP</small><b>{booking?.duties?.[0]?.pickup?.name || 'Patient pickup'}</b></span><span><small>HOSPITAL</small><b>{booking?.hospital?.name || booking?.hospitalSnapshot?.name || 'Hospital'}</b></span></div>
    <div className="scheduled-card-summary"><b>{countdown(booking?.scheduledFor, now)}</b><span>Estimated total ₹{Math.round(booking?.totalCost || 0).toLocaleString('en-IN')}</span></div>
    {!compact && <><p className="scheduled-card-dispatch">Ambulance will be assigned at {Number.isFinite(dispatchAt.getTime()) ? dispatchAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : 'about 60 minutes before pickup'}.</p><small>Booking ID · {booking?.reference || booking?._id}</small></>}
    {editable && <div className="scheduled-card-actions">{!editing ? <button type="button" onClick={() => { setEditing(true); setError('') }}><Pencil size={14} />Edit time</button> : <div className="scheduled-edit"><input type="datetime-local" min={bounds.min} max={bounds.max} value={scheduledFor} onChange={(event) => setScheduledFor(event.target.value)} /><button type="button" disabled={busy || !scheduledFor} onClick={updateTime}>Save</button><button type="button" disabled={busy} onClick={() => setEditing(false)}>Back</button></div>}<button type="button" className="scheduled-cancel-button" onClick={() => { setCancelOpen(true); setError('') }}><X size={14} />Cancel</button>{toolsEnabled && <button type="button" disabled={busy} onClick={dispatchNow}>Dispatch now</button>}</div>}
    {error && !cancelOpen && <p className="scheduled-error" role="alert">{error}</p>}
    {cancelOpen && <div className="scheduled-cancel-overlay" role="presentation"><form className="scheduled-cancel-dialog" onSubmit={cancel}><h2>Cancel scheduled booking?</h2><label>Reason<textarea required minLength={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>{error && <p role="alert">{error}</p>}<div><button type="button" disabled={busy} onClick={() => setCancelOpen(false)}>Keep booking</button><button type="submit" disabled={busy || reason.trim().length < 3}>{busy ? 'Cancelling…' : 'Cancel booking'}</button></div></form></div>}
    {!compact && <Link className="scheduled-card-open" to={`/track/${booking?._id}`}>View booking</Link>}
  </section>
}
