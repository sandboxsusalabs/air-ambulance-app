const staleMinutes = () => Math.max(1, Number(process.env.TRACKING_STALE_MINUTES) || 10);
// Expected future sample row: { tailNumber, lat, lng, speedKmph, altitudeFt, timestamp }.
// No dataset is connected yet, so TRACKING_SOURCE=sample deliberately returns unavailable.
function getTrackingSnapshot(booking) {
  if ((process.env.TRACKING_SOURCE || 'demo').toLowerCase() !== 'demo') return { state: 'unavailable', position: null, dataSource: 'sample', notice: 'Demo data' };
  const duties = [...(booking?.duties || [])].sort((a, b) => a.legIndex - b.legIndex);
  const duty = duties.find((item) => !['completed', 'cancelled'].includes(item.status)) || duties.at(-1);
  if (!duty) return { state: 'unavailable', position: null, dataSource: 'demo', notice: 'Demo data' };
  const active = !['pending', 'offered', 'accepted'].includes(duty.status);
  const from = duty.pickup, to = duty.drop;
  const valid = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);
  const progress = duty.status === 'completed' ? 1 : active ? Math.min(.95, Math.max(.05, (Date.now() - new Date(duty.updatedAt || Date.now()).getTime()) / 60000 / Math.max(1, duty.durationMin || 25))) : 0;
  // The demo adapter synthesizes a current position from booking status; no external feed can age out.
  const age = 0;
  const route = valid(from) && valid(to) ? [{ lat: from.lat, lng: from.lng }, { lat: to.lat, lng: to.lng }] : [];
  const position = valid(from) && valid(to) ? { lat: from.lat + (to.lat - from.lat) * progress, lng: from.lng + (to.lng - from.lng) * progress, bearing: 0, updatedAt: new Date(), source: 'demo' } : null;
  const stageLabel = ({ pending: 'Ambulance on the way', offered: 'Ambulance on the way', accepted: duty.type === 'air' ? 'Aircraft assigned' : 'Ambulance on the way', en_route_to_pickup: 'Ambulance on the way', arrived_pickup: 'Patient on board', patient_onboard: 'Patient on board', in_transit: duty.type === 'air' ? 'In flight' : 'Ambulance to hospital', completed: duty.type === 'air' ? 'Landed' : 'Arrived', cancelled: 'Journey ended' })[duty.status] || 'Ambulance on the way';
  const remainingMinutes = Math.max(0, Math.ceil(Number(duty.durationMin || 0) * (1 - progress)));
  const stale = !position || !Number.isFinite(age) || age > staleMinutes();
  return { state: stale ? 'stale' : 'fresh', legType: duty.type, stageLabel, progress: Math.min(1, Math.max(0, progress)), remainingMinutes, eta: new Date(Date.now() + remainingMinutes * 60000).toISOString(), position: stale ? null : position, route, totals: { distanceKm: duties.reduce((n, d) => n + (Number(d.distanceKm) || 0), 0), durationMinutes: duties.reduce((n, d) => n + (Number(d.durationMin) || 0), 0) }, dataSource: 'demo', notice: 'Demo data' };
}
module.exports = { getTrackingSnapshot, staleMinutes };
