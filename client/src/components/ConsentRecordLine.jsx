import { useEffect, useState } from 'react'
import api from '../services/api'
import './consent.css'
export default function ConsentRecordLine({ bookingId }) {
  const [record, setRecord] = useState(null)
  useEffect(() => { let alive = true; if (bookingId) api.get(`/consent/bookings/${bookingId}`).then(({ data }) => { if (alive) setRecord(data.consent || null) }).catch(() => {}); return () => { alive = false } }, [bookingId])
  if (!record) return null
  const version = record.noticeVersions?.privacy || '—'
  return <small className="consent-record-line">Consent recorded {record.at ? new Date(record.at).toLocaleString() : ''} · privacy notice v{version}{record.basis === 'emergency_authority' ? ' · emergency review pending' : ''}</small>
}
