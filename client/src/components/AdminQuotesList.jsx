import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import api from '../services/api'
import useDispatchSocket from '../hooks/useDispatchSocket'

const money = (amount) => `₹${Number(amount || 0).toLocaleString('en-IN')}`
export default function AdminQuotesList() {
  const [quotes, setQuotes] = useState([])
  const [error, setError] = useState('')
  const load = useCallback(async () => { try { const { data } = await api.get('/quotes/admin'); setQuotes(data.quotes || []); setError('') } catch (e) { setError(e.userMessage || 'Could not load quote audit.') } }, [])
  useEffect(() => { load(); const timer = window.setInterval(load, 10000); return () => window.clearInterval(timer) }, [load])
  const handlers = useMemo(() => ({ 'quote:updated': load }), [load])
  useDispatchSocket(handlers)
  return <section className="admin-quotes-card"><header><div><p>QUOTE AUDIT</p><h2>Quote requests</h2></div><button type="button" onClick={load} aria-label="Refresh quote audit"><RefreshCw size={15}/></button></header>{error && <p role="alert">{error}</p>}{quotes.length ? <div className="admin-quotes-list">{quotes.map((quote) => <article key={quote._id}><div><b>{quote.requestRef}</b><span>{quote.status} · {quote.rider?.name || quote.rider?.phone || 'Rider'} → {quote.operator?.companyName || 'Operator'}</span><small>{quote.mission?.patient?.name || 'Patient'} · {quote.mission?.tailNumber || 'Aircraft'}</small></div><dl><dt>Operator charge</dt><dd>{money(quote.operatorCharge)}</dd><dt>Aeromed share</dt><dd>{money(quote.fareRecord?.aeromedShare)}</dd><dt>Customer total</dt><dd>{money(quote.customerTotal)}</dd></dl><small>Rule v{quote.fareRecord?.ruleVersion ?? '—'} · {quote.validUntil ? new Date(quote.validUntil).toLocaleString() : 'No expiry'}</small></article>)}</div> : <p className="admin-quotes-empty">No quote requests yet.</p>}</section>
}
