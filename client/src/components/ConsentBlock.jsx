import { useEffect, useMemo, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import api from '../services/api'
import './consent.css'

const types = ['privacy', 'terms', 'disclaimer']
const labels = { privacy: 'I have read the privacy notice and consent to my (or the patient’s) information being used to coordinate this transfer', terms: 'I accept the terms', disclaimer: 'I understand estimates and availability are not guaranteed' }
const relationships = ['spouse', 'parent', 'child', 'relative', 'friend', 'hospital staff', 'other']
export default function ConsentBlock({ onChange = () => {} }) {
  const [notices, setNotices] = useState([]); const [checked, setChecked] = useState({}); const [givenBy, setGivenBy] = useState('patient'); const [relationship, setRelationship] = useState('self'); const [emergency, setEmergency] = useState(false); const [emergencyNote, setEmergencyNote] = useState(''); const [error, setError] = useState(''); const [loading, setLoading] = useState(true)
  useEffect(() => { let alive = true; api.get('/notices/active').then(({ data }) => { if (alive) { setNotices(Array.isArray(data.notices) ? data.notices : []); setError('') } }).catch((e) => { if (alive) setError(e.userMessage || 'Notices are temporarily unavailable. You may still use the emergency option.') }).finally(() => { if (alive) setLoading(false) }); return () => { alive = false } }, [])
  const versions = useMemo(() => Object.fromEntries(types.map((type) => [type, String(notices.find((notice) => notice.type === type)?.version || '')])), [notices])
  const allChecked = types.every((type) => checked[type]); const ready = emergency ? emergencyNote.trim().length >= 3 : allChecked && types.every((type) => versions[type]);
  useEffect(() => { onChange({ ready, payload: { noticeVersions: versions, purposes: types.filter((type) => checked[type]), givenBy, relationship, basis: emergency ? 'emergency_authority' : 'consent', emergencyNote, method: Capacitor.isNativePlatform() ? 'android app' : 'web' } }) }, [ready, versions, checked, givenBy, relationship, emergency, emergencyNote, onChange])
  const byType = Object.fromEntries(notices.map((notice) => [notice.type, notice]));
  return <section className="consent-block" aria-label="Consent"><div><b>Consent for this transfer</b><p>We use the information you provide to coordinate this ambulance transfer and share relevant details with the hospital and care team.</p></div>
    {error && <p className="consent-error" role="status">{error}</p>}{loading && <p className="consent-muted">Loading current notices…</p>}
    <div className="consent-notice-links">{types.map((type) => <a key={type} href={`/${type}`} target="_blank" rel="noreferrer">Read {type === 'privacy' ? 'privacy notice' : type === 'terms' ? 'terms' : 'disclaimer'}{byType[type]?.version ? ` v${byType[type].version}` : ''}</a>)}</div>
    {!emergency && types.map((type) => <label className="consent-check" key={type}><input type="checkbox" checked={Boolean(checked[type])} onChange={(e) => setChecked({ ...checked, [type]: e.target.checked })}/><span>{labels[type]}</span></label>)}
    <div className="consent-identity"><label>Who is submitting?<select value={givenBy} onChange={(e) => { setGivenBy(e.target.value); setRelationship(e.target.value === 'patient' ? 'self' : 'parent') }}><option value="patient">The patient</option><option value="representative">A representative</option></select></label>{givenBy === 'representative' && <label>Relationship<select value={relationship === 'self' ? 'parent' : relationship} onChange={(e) => setRelationship(e.target.value)}>{relationships.map((item) => <option key={item}>{item}</option>)}</select></label>}</div>
    <label className="consent-emergency"><input type="checkbox" checked={emergency} onChange={(e) => setEmergency(e.target.checked)}/><span>I am acting in an emergency and cannot give full consent right now</span></label>
    {emergency && <label className="consent-emergency-note">Brief emergency note<textarea required maxLength={500} rows={2} value={emergencyNote} onChange={(e) => setEmergencyNote(e.target.value)} placeholder="Why can full consent not be provided now?"/></label>}
    <p className={`consent-status ${ready ? 'ready' : ''}`} role="status">{ready ? emergency ? 'Emergency authority will be recorded for administrator review.' : 'Consent will be recorded with the current notice versions.' : emergency ? 'Add a short emergency note to continue.' : 'Please tick all three boxes to continue, or use the emergency option.'}</p>
  </section>
}
