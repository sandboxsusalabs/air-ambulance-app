import { useCallback, useEffect, useState } from 'react'
import api from '../services/api'
import FeasibilityChecklist from './FeasibilityChecklist'

export default function FeasibilityPanel({ bookingId, quoteId }) {
  const [check, setCheck] = useState(null); const [error, setError] = useState(''); const [loading, setLoading] = useState(true)
  const url = bookingId ? `/feasibility/operator/booking/${bookingId}` : `/feasibility/operator/quote/${quoteId}`
  const load = useCallback(async () => { try { const { data } = await api.get(url); setCheck(data.check); setError('') } catch (e) { setError(e.userMessage || 'Feasibility checklist is unavailable.') } finally { setLoading(false) } }, [url])
  useEffect(() => { load(); const timer = window.setInterval(load, 8000); return () => window.clearInterval(timer) }, [load])
  return <section className="feasibility-panel">{loading && <p>Loading feasibility checklist…</p>}{error && !check && <p className="portal-message" role="status">{error}</p>}{check && <FeasibilityChecklist check={check} onChanged={setCheck} />}</section>
}
