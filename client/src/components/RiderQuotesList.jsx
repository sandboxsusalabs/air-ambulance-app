import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import api from '../services/api'

export default function RiderQuotesList() {
  const [quotes, setQuotes] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => { try { const { data } = await api.get('/quotes/mine'); setQuotes(data.quotes || []); setError('') } catch (e) { setError(e.userMessage || 'Could not load your quotes.') } finally { setLoading(false) } }, [])
  useEffect(() => { load(); const timer = window.setInterval(load, 10000); return () => window.clearInterval(timer) }, [load])
  useEffect(() => { const refresh = () => load(); window.addEventListener('quotes:refresh', refresh); return () => window.removeEventListener('quotes:refresh', refresh) }, [load])
  if (loading) return <div className="my-bookings-loading">Loading quotes…</div>
  if (error) return <div className="my-bookings-error" role="alert">{error} <button type="button" onClick={load}><RefreshCw size={13}/>Retry</button></div>
  if (!quotes.length) return <div className="my-bookings-empty"><span>₹</span><b>No quote requests yet</b><p>Request an operator quote from the booking review step.</p><Link to="/">Plan a journey</Link></div>
  return <div className="my-booking-list">{quotes.map((quote) => <Link className="my-booking-row rider-quote-row" key={quote._id} to={`/quote/${quote._id}`}><span className="my-booking-symbol">₹</span><span className="my-booking-main"><small>{quote.requestRef} · {new Date(quote.createdAt).toLocaleString()}</small><b>{quote.mission?.hospitalSnapshot?.name || 'Air ambulance quote'}</b><span>{quote.mission?.tailNumber || 'Aircraft to be confirmed'} · {quote.estimateLabel}</span></span><span className={`tracking-list-chip quote-chip-${quote.status}`}>{quote.status}</span><ArrowRight size={17}/></Link>)}</div>
}
