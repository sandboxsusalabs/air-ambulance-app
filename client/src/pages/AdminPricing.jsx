import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, BadgeDollarSign, Plus, Search, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import api from '../services/api'
import { useAuthStore } from '../state/authStore'
import './adminPricing.css'

const emptyRule = { name: '', aeromedFixedShare: '', aircraftCategory: '', minKm: '', maxKm: '', routeFrom: '', routeTo: '' }
const money = (amount) => `₹${Number(amount || 0).toLocaleString('en-IN')}`

export default function AdminPricing() {
  const role = useAuthStore((state) => state.user?.role)
  const [rules, setRules] = useState([])
  const [fare, setFare] = useState(null)
  const [fareId, setFareId] = useState('')
  const [form, setForm] = useState(emptyRule)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const loadRules = useCallback(async () => { try { const { data } = await api.get('/admin/pricing-rules'); setRules(data) } catch (e) { setError(e.userMessage || 'Could not load pricing rules.') } }, [])
  useEffect(() => { const timer = window.setTimeout(loadRules, 0); return () => window.clearTimeout(timer) }, [loadRules])
  const saveRule = async (event) => {
    event.preventDefault(); setError(''); setNotice('')
    try {
      const payload = { name: form.name, aeromedFixedShare: Number(form.aeromedFixedShare), ...(form.aircraftCategory ? { aircraftCategory: form.aircraftCategory } : {}), ...(form.minKm !== '' || form.maxKm !== '' ? { distanceBand: { ...(form.minKm !== '' ? { minKm: Number(form.minKm) } : {}), ...(form.maxKm !== '' ? { maxKm: Number(form.maxKm) } : {}) } } : {}), ...(form.routeFrom ? { routeFrom: form.routeFrom.toUpperCase() } : {}), ...(form.routeTo ? { routeTo: form.routeTo.toUpperCase() } : {}) }
      await api.post('/admin/pricing-rules', payload); setForm(emptyRule); setNotice('New pricing rule version created.'); await loadRules()
    } catch (e) { setError(e.response?.data?.message || e.userMessage || 'Could not create pricing rule.') }
  }
  const lookupFare = async (event) => { event.preventDefault(); setFare(null); setError(''); try { const { data } = await api.get(`/admin/fare/${encodeURIComponent(fareId)}`); setFare(data) } catch (e) { setError(e.response?.data?.message || e.userMessage || 'Could not find fare.') } }
  const deactivate = async (id) => { setError(''); try { await api.patch(`/admin/pricing-rules/${id}`); await loadRules() } catch (e) { setError(e.userMessage || 'Could not deactivate rule.') } }
  if (role !== 'admin') return <main className="pricing-page"><section className="pricing-content"><div className="pricing-alert" role="alert">Admin access is required to view pricing details.</div><Link to="/">Return to home</Link></section></main>
  return <main className="pricing-page"><header className="pricing-header"><Link to="/admin" aria-label="Back to admin"><ArrowLeft size={18} /></Link><span><BadgeDollarSign size={21} /><span><b>Fare engine</b><small>Pricing rules and fare audit</small></span></span><ShieldCheck size={20} /></header>
    <div className="pricing-content"><section className="pricing-intro"><p>ADMINISTRATION</p><h1>Pricing</h1><span>Manage versioned fare rules and review internal fare records.</span></section>
      {error && <div className="pricing-alert" role="alert">{error}</div>}{notice && <div className="pricing-notice" role="status">{notice}</div>}
      <section className="pricing-card"><div className="pricing-card-title"><div><h2>Pricing rules</h2><p>Every update creates a new version.</p></div><span>{rules.filter((rule) => rule.active).length} active</span></div><div className="pricing-table-wrap"><table><thead><tr><th>Rule</th><th>Version</th><th>Conditions</th><th>Aeromed share</th><th>State</th><th /></tr></thead><tbody>{rules.map((rule) => <tr key={rule._id}><td>{rule.name}</td><td>v{rule.version}</td><td>{rule.distanceBand ? `${rule.distanceBand.minKm ?? 0}–${rule.distanceBand.maxKm ?? '∞'} km` : rule.aircraftCategory || 'Default'}{rule.routeFrom || rule.routeTo ? ` · ${rule.routeFrom || '*'} → ${rule.routeTo || '*'}` : ''}</td><td>{money(rule.aeromedFixedShare)}</td><td><i className={rule.active ? 'pricing-state active' : 'pricing-state'}>{rule.active ? 'Active' : 'Inactive'}</i></td><td>{rule.active && <button type="button" className="pricing-text-button" onClick={() => deactivate(rule._id)}>Deactivate</button>}</td></tr>)}</tbody></table>{!rules.length && <p className="pricing-empty">No rules yet. Run the fare seed to add defaults.</p>}</div></section>
      <div className="pricing-lower"><section className="pricing-card"><div className="pricing-card-title"><div><h2>Create a new version</h2><p>Use the same name to supersede its active version.</p></div><Plus size={19} /></div><form className="pricing-form" onSubmit={saveRule}><label>Rule name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label><label>Aeromed fixed share (₹)<input required type="number" min="0" value={form.aeromedFixedShare} onChange={(e) => setForm({ ...form, aeromedFixedShare: e.target.value })} /></label><label>Aircraft category<input value={form.aircraftCategory} onChange={(e) => setForm({ ...form, aircraftCategory: e.target.value })} /></label><div className="pricing-pair"><label>Minimum km<input type="number" min="0" value={form.minKm} onChange={(e) => setForm({ ...form, minKm: e.target.value })} /></label><label>Maximum km<input type="number" min="0" value={form.maxKm} onChange={(e) => setForm({ ...form, maxKm: e.target.value })} /></label></div><div className="pricing-pair"><label>From airport<input maxLength="3" value={form.routeFrom} onChange={(e) => setForm({ ...form, routeFrom: e.target.value })} /></label><label>To airport<input maxLength="3" value={form.routeTo} onChange={(e) => setForm({ ...form, routeTo: e.target.value })} /></label></div><button className="pricing-primary" type="submit">Create version</button></form></section>
        <section className="pricing-card"><div className="pricing-card-title"><div><h2>Fare lookup</h2><p>Internal breakdown and audit trail.</p></div><Search size={19} /></div><form className="fare-lookup" onSubmit={lookupFare}><input aria-label="Fare record ID" placeholder="Enter fare ID" required value={fareId} onChange={(e) => setFareId(e.target.value)} /><button type="submit">Look up</button></form>{fare && <div className="fare-detail"><div className="fare-total"><small>Customer total</small><b>{money(fare.customerTotal)}</b></div><dl><dt>Operator charge</dt><dd>{money(fare.operatorCharge)}</dd><dt>Aeromed share · rule v{fare.ruleVersion}</dt><dd>{money(fare.aeromedShare)}</dd><dt>Taxes</dt><dd>{money(fare.taxes?.total)}</dd><dt>Margin</dt><dd>{money(fare.margin)}</dd></dl><h3>Revisions</h3>{fare.revisions?.length ? fare.revisions.map((item, index) => <p key={`rev-${index}`}>{new Date(item.at).toLocaleString()} · {item.by} · {item.reason}: {money(item.oldTotal)} → {money(item.newTotal)}</p>) : <small>No revisions</small>}<h3>Overrides</h3>{fare.overrides?.length ? fare.overrides.map((item, index) => <p key={`override-${index}`}>{new Date(item.at).toLocaleString()} · {item.by} approved by {item.approver} · {item.reason}: {money(item.oldValue)} → {money(item.newValue)}</p>) : <small>No overrides</small>}</div>}</section></div>
    </div></main>
}
