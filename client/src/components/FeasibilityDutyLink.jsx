import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../services/api'

export default function FeasibilityDutyLink({ bookingId }) {
  const [status, setStatus] = useState('not_started')
  useEffect(() => { if (!bookingId) return undefined; let live = true; const load = () => api.get(`/feasibility/operator/booking/${bookingId}`).then(({ data }) => { if (live) setStatus(data.check?.overall || 'not_started') }).catch(() => {}); load(); const timer = window.setInterval(load, 7000); return () => { live = false; window.clearInterval(timer) } }, [bookingId])
  if (!bookingId) return null
  return <Link className="feasibility-duty-link" to={`/operator/feasibility/${bookingId}`}><span>Feasibility checklist</span><b className={`portal-chip ${status}`}>{status.replaceAll('_',' ')}</b></Link>
}
