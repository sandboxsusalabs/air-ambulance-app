import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Clock3, MessageCircle, ShieldCheck, Volume2, VolumeX, X } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import api from '../services/api'
import useDispatchSocket from '../hooks/useDispatchSocket'
import useQuoteAlertEffects from '../hooks/useQuoteAlertEffects'
import './quoteFlow.css'

const currency = (amount) => `₹${Number(amount || 0).toLocaleString('en-IN')}`
const timeLeft = (until, now) => { const seconds = Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000)); return `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}` }

export default function QuotePage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [quote, setQuote] = useState(null)
  const [question, setQuestion] = useState('')
  const [now, setNow] = useState(Date.now())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [alertCount, setAlertCount] = useState(0)
  const [quoteAlertToast, setQuoteAlertToast] = useState('')
  const { muted: quoteAlertsMuted, setMuted: setQuoteAlertsMuted, notify: notifyQuoteAlert } = useQuoteAlertEffects(alertCount)
  const seenUpdateRef = useRef('')
  const load = useCallback(async () => { try { const { data } = await api.get(`/quotes/${id}`); setQuote(data); setError(''); const version = String(data.updatedAt || data.createdAt || ''); if (version && seenUpdateRef.current !== version) { await api.post(`/quotes/${id}/seen`); seenUpdateRef.current = version } } catch (e) { setError(e.response?.data?.message || e.userMessage || 'Could not load this quote.') } }, [id])
  useEffect(() => { load(); const poll = window.setInterval(load, 5000); const clock = window.setInterval(() => setNow(Date.now()), 1000); return () => { window.clearInterval(poll); window.clearInterval(clock) } }, [load])
  const onUpdated = useCallback((event) => {
    if (event?.quoteId && String(event.quoteId) !== String(id)) return
    if (event?.actorRole === 'operator' && ['quoted', 'revised'].includes(event.activity)) {
      const nextQuote = event.quote || quote || {}
      const departure = nextQuote.mission?.airports?.departure?.name?.split(' (')[0] || 'Departure'
      const arrival = nextQuote.mission?.airports?.arrival?.name?.split(' (')[0] || nextQuote.mission?.hospitalSnapshot?.name || 'Destination'
      const message = `${event.activity === 'revised' ? 'Quote revised' : 'Quote ready'}: ${departure} to ${arrival}`
      setQuoteAlertToast(message); setAlertCount((count) => count + 1)
      notifyQuoteAlert(event.activity === 'revised' ? 'Quote revised' : 'Quote ready', `${departure} to ${arrival}`)
    }
    load()
  }, [id, load, quote, notifyQuoteAlert])
  useDispatchSocket({ 'quote:updated': onUpdated })
  const act = async (endpoint, body = {}) => {
    setBusy(true); setError(''); setNotice('')
    try { const { data } = await api.post(`/quotes/${id}/${endpoint}`, body); setQuote(data); setNotice(endpoint === 'accept' ? 'Quote accepted. Dispatch is starting.' : endpoint === 'decline' ? 'Quote declined.' : 'Question sent to the operator.'); if (endpoint === 'accept' && data.booking) window.setTimeout(() => navigate(`/track/${data.booking}`), 700) }
    catch (e) { setError(e.response?.data?.message || e.userMessage || 'Could not update this quote.') }
    finally { setBusy(false) }
  }
  const submitQuestion = async (event) => { event.preventDefault(); if (!question.trim()) return; await act('question', { note: question.trim() }); setQuestion('') }
  const quoteIsLive = quote && ['quoted', 'revised'].includes(quote.status) && new Date(quote.validUntil).getTime() > now
  const canRespond = quote && ['requested', 'quoted', 'revised'].includes(quote.status) && new Date(quote.validUntil).getTime() > now
  return <main className="quote-page"><header className="quote-header"><Link to="/my-bookings" aria-label="Back to my bookings"><ArrowLeft size={18} /></Link><span><ShieldCheck size={20} /><b>AirAmbulance quote</b></span><button className="quote-mute-toggle" type="button" onClick={() => setQuoteAlertsMuted((value) => !value)} aria-label={quoteAlertsMuted ? 'Unmute quote alerts' : 'Mute quote alerts'} title={quoteAlertsMuted ? 'Unmute quote alerts' : 'Mute quote alerts'}>{quoteAlertsMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}</button><Link to="/my-bookings">My bookings</Link></header>
    {!quote ? <section className="quote-content"><p className={error ? 'quote-alert' : 'quote-loading'} role={error ? 'alert' : undefined}>{error || 'Loading quote…'}</p>{error && <button className="quote-secondary" type="button" onClick={load}>Try again</button>}</section> : <><section className="quote-content"><p className="quote-eyebrow">REQUEST {quote.requestRef}</p><div className="quote-title-line"><div><h1>Your operator quote</h1><span>{quote.mission?.tailNumber || 'Aircraft assignment pending'} · {quote.mission?.hospitalSnapshot?.name || 'Hospital destination'}</span>{quote.missionType && <small className="mission-type-chip">{quote.missionType.replaceAll('_', ' ')}</small>}{Number.isFinite(Number(quote.aircraftPositioningMinutes)) && quote.aircraftPositioningMinutes !== null && <small className="quote-positioning-note">Aircraft positioning: {quote.aircraftPositioningMinutes} min (operator estimate)</small>}</div><span className={`quote-status ${quote.status}`}>{quote.status}</span></div>
      <div className={`quote-confidence ${quoteIsLive ? 'confirmed' : ''}`}><b>{quote.estimateLabel}</b><span>{quote.status === 'requested' ? 'The operator is preparing a quote. No payment or dispatch has started.' : quote.status === 'revised' ? 'The price changed. Review the reason and approve the revised terms to continue.' : quote.status === 'accepted' ? 'Accepted · dispatch is being started.' : quote.status === 'expired' ? 'This quote has expired and cannot be accepted.' : quote.status === 'declined' || quote.status === 'withdrawn' ? 'This quote is no longer active.' : 'Operator availability and price have been confirmed for the validity period.'}</span></div>
      {quote.status === 'revised' && quote.revisions?.length > 0 && <section className="quote-revision-card"><b>Price revision requires your approval</b>{quote.revisions.map((item, index) => <div key={`${item.termsVersion}-${index}`}><span>Original / previous total</span><b>{currency(item.oldTotal)}</b><span>Revised total</span><b>{currency(item.newTotal)}</b><p>{item.reason}</p></div>)}</section>}
      {quote.status === 'requested' ? <section className="quote-waiting-card"><Clock3 size={18} /><div><b>Waiting for an operator</b><span>We’ll update this page when an operator responds. Request expires {new Date(quote.validUntil).toLocaleString()}.</span></div></section> : <>
        <section className="quote-breakdown"><div className="quote-airfare"><span>Consolidated air ambulance fare</span><b>{currency(quote.airFare?.amount)}</b></div>{(quote.addOns || []).map((item) => <div className="quote-line" key={item.key}><span>{item.label}</span><b>{currency(item.price)}</b></div>)}{quote.taxes && <div className="quote-line"><span>Taxes ({Math.round(Number(quote.taxes.gstRate || 0) * 100)}% GST) <small>To be confirmed by finance</small></span><b>{currency(quote.taxes.total)}</b></div>}<div className="quote-total"><span>Total payable</span><b>{currency(quote.total)}</b></div></section>
        <div className="quote-expiry"><Clock3 size={16} /><span>Quote valid for</span><b>{timeLeft(quote.validUntil, now)}</b><small>Until {new Date(quote.validUntil).toLocaleString()}</small></div>
        <section className="quote-terms-grid"><article><h2>Included</h2>{quote.inclusions?.length ? <ul>{quote.inclusions.map((item, i) => <li key={i}>{item}</li>)}</ul> : <p>No inclusions listed.</p>}</article><article><h2>Not included</h2>{quote.exclusions?.length ? <ul>{quote.exclusions.map((item, i) => <li key={i}>{item}</li>)}</ul> : <p>No exclusions listed.</p>}</article><article><h2>Cancellation terms</h2><p>{quote.cancellationTerms || 'No cancellation terms supplied.'}</p></article><article><h2>Payment terms</h2><p>{quote.paymentTerms || 'No payment terms supplied.'}</p></article></section>
      </>}
      {quote.messages?.length > 0 && <section className="quote-messages"><h2><MessageCircle size={16} />Questions and notes</h2>{quote.messages.map((item, i) => <p key={`${item.at}-${i}`}>{item.body}</p>)}</section>}
      {quote.revisions?.length > 0 && quote.status !== 'revised' && <section className="quote-history"><h2>Quote history</h2>{quote.revisions.map((item, i) => <p key={`${item.at}-${i}`}>{item.reason} · {currency(item.oldTotal)} → {currency(item.newTotal)} · {item.approved ? 'approved' : 'awaiting approval'}</p>)}</section>}
      {error && <p className="quote-alert" role="alert">{error}</p>}{notice && <p className="quote-notice" role="status">{notice}</p>}
      {canRespond && <section className="quote-actions"><form onSubmit={submitQuestion}><label htmlFor="quote-question">Ask a question</label><textarea id="quote-question" maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask the operator about this quote"/><button type="submit" className="quote-secondary" disabled={busy || !question.trim()}><MessageCircle size={15} />Send question</button></form><div>{quoteIsLive && <button className="quote-primary" type="button" disabled={busy} onClick={() => act('accept') }><Check size={17} />{quote.status === 'revised' ? 'Approve revised quote' : 'Accept quote'}</button>}<button className="quote-danger" type="button" disabled={busy} onClick={() => act('decline', { reason: 'Declined by rider' })}><X size={16} />Decline</button></div></section>}
    </section><footer className="quote-mobile-footer"><Link to="/my-bookings">Back to quotes</Link>{canRespond && <button className="quote-danger" disabled={busy} onClick={() => act('decline', { reason: 'Declined by rider' })}><X size={15} />Decline</button>}{quoteIsLive && <button className="quote-primary" disabled={busy} onClick={() => act('accept')}><Check size={17} />{quote.status === 'revised' ? 'Approve revised quote' : 'Accept quote'}</button>}</footer>{quoteAlertToast && <aside className="quote-alert-toast rider-quote-alert-toast" role="status"><span>{quoteAlertToast}</span><button type="button" onClick={() => { setQuoteAlertToast(''); setAlertCount(0); load() }}>Open quote</button><button type="button" aria-label="Dismiss quote alert" onClick={() => setQuoteAlertToast('')}>×</button></aside>}</>}
  </main>
}
