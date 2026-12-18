import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Check, RefreshCw, ShieldAlert, UserPlus } from 'lucide-react'
import { Link } from 'react-router-dom'
import api from '../services/api'
import './hospitalPortal.css'

const blankForm = { phone: '', staffName: '', hospitalId: '', roleInOrg: 'staff' }

export default function AdminHospitals() {
  const [hospitals, setHospitals] = useState([]); const [directory, setDirectory] = useState([]); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busyId, setBusyId] = useState(''); const [form, setForm] = useState(blankForm)
  const load = useCallback(async () => {
    try { const [{ data: accounts }, { data: catalogue }] = await Promise.all([api.get('/admin/hospitals'), api.get('/admin/hospitals/directory')]); setHospitals(accounts.hospitals || []); setDirectory(catalogue.hospitals || []); setError('') }
    catch (requestError) { setError(requestError.response?.data?.message || requestError.userMessage || 'Could not load hospital accounts.') }
  }, [])
  useEffect(() => { load() }, [load])
  const createAccount = async (event) => {
    event.preventDefault(); setBusyId('create'); setError(''); setNotice('')
    try { await api.post('/admin/hospitals', form); setForm(blankForm); setNotice('Hospital account created. The staff member can sign in with OTP 123456.'); await load() }
    catch (requestError) { setError(requestError.response?.data?.message || requestError.userMessage || 'Could not create hospital account.') }
    finally { setBusyId('') }
  }
  const setStatus = async (entry, kind, value) => {
    setBusyId(entry._id); setError(''); setNotice('')
    try { await api.patch(`/admin/hospitals/${kind === 'active' ? entry._id : entry.hospital._id}/${kind}`, kind === 'active' ? { active: value } : { status: value }); await load() }
    catch (requestError) { setError(requestError.response?.data?.message || requestError.userMessage || 'Could not update hospital account.') }
    finally { setBusyId('') }
  }
  return <main className="hp-admin"><header><Link to="/admin"><ArrowLeft size={17} />Admin</Link><div><small>ADMINISTRATION</small><h1>Hospital accounts</h1></div><button onClick={load}><RefreshCw size={16} />Refresh</button></header>
    {error && <p className="hp-message" role="alert">{error}</p>}{notice && <p className="hp-message" role="status">{notice}</p>}
    <form className="hp-admin-create" onSubmit={createAccount}><div><small>ACCOUNT ACCESS</small><h2>Create hospital account</h2><p>Choose a hospital from the directory, then assign a staff login.</p></div><div className="hp-admin-create-grid">
      <label className="hp-field">Phone<input required inputMode="tel" autoComplete="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="10 digit phone number" /></label>
      <label className="hp-field">Staff name<input required maxLength="120" value={form.staffName} onChange={(event) => setForm({ ...form, staffName: event.target.value })} /></label>
      <label className="hp-field">Hospital directory<select required value={form.hospitalId} onChange={(event) => setForm({ ...form, hospitalId: event.target.value })}><option value="">Choose a hospital</option>{directory.map((hospital) => <option key={hospital._id} value={hospital._id}>{hospital.name} · {hospital.city}</option>)}</select></label>
      <label className="hp-field">Role in organisation<select value={form.roleInOrg} onChange={(event) => setForm({ ...form, roleInOrg: event.target.value })}><option value="staff">Staff</option><option value="admin">Administrator</option></select></label>
    </div><button className="hp-primary" type="submit" disabled={busyId === 'create' || !directory.length}><UserPlus size={17} />{busyId === 'create' ? 'Creating…' : 'Create account'}</button></form>
    <section className="hp-admin-list">{hospitals.map((entry) => { const profile = entry.profile || {}; const hospital = entry.hospital || {}; const account = entry.user || {}; const status = profile.verificationStatus || 'pending'; return <article key={entry._id}><div className="hp-admin-card-head"><div><h2>{hospital.name || 'Hospital'}</h2><span>{hospital.city || 'City unavailable'} · {account.phone || 'No phone'} · {entry.roleInOrg || 'staff'}</span></div><div className="hp-admin-statuses"><b className={`hp-chip ${status}`}>{status}</b><b className={`hp-chip ${entry.active ? 'verified' : 'suspended'}`}>{entry.active ? 'active' : 'inactive'}</b></div></div><div className="hp-admin-details"><span><b>Legal name</b>{profile.legalName || 'Not provided'}</span><span><b>Registration</b>{profile.registrationNumber || 'Not provided'}</span><span><b>Address</b>{profile.address || hospital.state || 'Not provided'}</span><span><b>Specialties</b>{(profile.specialties || []).join(', ') || 'Not provided'}</span></div><div className="hp-admin-actions"><button disabled={busyId === entry._id || status === 'verified'} onClick={() => setStatus(entry, 'verification', 'verified')}><Check size={16} />Verify</button>{entry.active ? <button className="suspend" disabled={busyId === entry._id} onClick={() => setStatus(entry, 'active', false)}><ShieldAlert size={16} />Suspend</button> : <button disabled={busyId === entry._id} onClick={() => setStatus(entry, 'active', true)}><Check size={16} />Reactivate</button>}</div></article>})}
      {!hospitals.length && !error && <div className="hp-admin-empty"><h2>No hospital accounts yet</h2><p>Create an account above and link it to a hospital in the directory. The account will start with a pending profile and no reported availability.</p></div>}
    </section></main>
}
