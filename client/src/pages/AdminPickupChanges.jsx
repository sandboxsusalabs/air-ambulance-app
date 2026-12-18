import { useEffect, useState } from 'react'
import api from '../services/api'
import './pickupChanges.css'

export default function AdminPickupChanges() {
  const [changes, setChanges] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [review, setReview] = useState(null)
  const [reason, setReason] = useState('')
  const load = async () => { try { const { data } = await api.get('/admin/pickup-changes'); setChanges(data.changes || []); setError('') } catch (e) { setError(e.userMessage || 'Could not load pickup changes.') } }
  useEffect(() => { load() }, [])
  const decide = async () => { if (!reason.trim()) return; setBusy(String(review.change._id)); try { await api.post(`/admin/pickup-changes/${review.change._id}/review`, { action: review.action, reason }); setReview(null); setReason(''); await load() } catch (e) { setError(e.userMessage || 'Could not review this change.') } finally { setBusy('') } }
  return <main className="pickup-admin"><header><a href="/admin/console">← Admin Console</a><h1>Pickup change requests</h1><p>Pending requests keep the current pickup active until approval.</p></header>{error && <p role="alert">{error}</p>}{!changes.length && !error && <p>No pickup changes are waiting for review.</p>}{changes.map((item) => <article key={item._id}><h2>{item.booking?.reference || 'Booking'}</h2><p><b>Old:</b> {item.old?.address} ({item.old?.lat}, {item.old?.lng})</p><p><b>New:</b> {item.new?.address} ({item.new?.lat}, {item.new?.lng})</p><p>{item.distanceMovedKm} km moved · {item.estimatesBefore?.distance} km / {item.estimatesBefore?.time} min → {item.estimatesAfter?.distance} km / {item.estimatesAfter?.time} min · ground cost ₹{item.estimatesBefore?.groundCost} → ₹{item.estimatesAfter?.groundCost}</p><p>Reason: {item.reason}</p>{String(item.airportBefore?.id || '') !== String(item.airportAfter?.id || '') && <strong>Departure airport changed. Aircraft and flight leg need manual review.</strong>}<div><button disabled={busy === String(item._id)} onClick={() => { setReview({ change: item, action: 'approved' }); setReason('') }}>Approve</button><button disabled={busy === String(item._id)} onClick={() => { setReview({ change: item, action: 'rejected' }); setReason('') }}>Reject</button></div></article>)}{review && <div className="pickup-review-backdrop" role="presentation"><section role="dialog" aria-modal="true" aria-labelledby="pickup-review-title"><h2 id="pickup-review-title">{review.action === 'approved' ? 'Approve' : 'Reject'} pickup change?</h2><p>{review.change.old?.address} → {review.change.new?.address}</p><label>Review reason<textarea value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label><div><button type="button" onClick={() => setReview(null)}>Cancel</button><button type="button" disabled={!reason.trim() || Boolean(busy)} onClick={decide}>{busy ? 'Saving…' : `Confirm ${review.action}`}</button></div></section></div>}</main>
}
