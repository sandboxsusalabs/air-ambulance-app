const crypto = require('crypto');
const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const Duty = require('../models/Duty');
const TrackingLink = require('../models/TrackingLink');
const { rules } = require('../config/trackingLinks');
const { getTrackingSnapshot, staleMinutes } = require('../services/trackingProvider');
const { logAdminAction } = require('../services/adminAuditService');
const generic = { message: 'Link expired or no longer available.' };
const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');
const canUse = (row) => !row.revokedAt && row.expiresAt > new Date();
const public404 = (res) => res.status(404).json(generic);
const city = (value) => (typeof value === 'string' ? value.split(',').at(-1).trim().slice(0, 80) : '');
exports.create = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Booking not found.' });
  const booking = await Booking.findOne({ _id: req.params.id, rider: req.user._id }).select('_id reference');
  if (!booking) return res.status(404).json({ message: 'Booking not found.' });
  const activeCount = await TrackingLink.countDocuments({ booking: booking._id, revokedAt: null, expiresAt: { $gt: new Date() } });
  if (activeCount >= 5) return res.status(409).json({ message: 'This booking already has 5 active tracking links.' });
  const body = req.body || {}, expiresInHours = Number(body.expiresInHours ?? (await rules()).defaultExpiryHours);
  if (![6, 24, 72].includes(expiresInHours) || (body.scope && !['status_eta', 'status_eta_map'].includes(body.scope)) || (body.label !== undefined && (typeof body.label !== 'string' || body.label.length > 80)) || (body.showHospitalName !== undefined && typeof body.showHospitalName !== 'boolean')) return res.status(400).json({ message: 'Invalid tracking link settings.' });
  const token = crypto.randomBytes(32).toString('base64url');
  const link = await TrackingLink.create({ booking: booking._id, createdBy: req.user._id, tokenHash: hash(token), tokenPrefix: token.slice(0, 6), label: body.label?.trim(), scope: body.scope || 'status_eta_map', showHospitalName: body.showHospitalName !== false, expiresAt: new Date(Date.now() + expiresInHours * 3600000) });
  await logAdminAction({ actor: req.user, action: 'tracking_link_created', targetType: 'TrackingLink', targetId: link._id, reason: `Created link ${link.tokenPrefix}`, after: { tokenPrefix: link.tokenPrefix } });
  const base = (process.env.PUBLIC_TRACKING_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  res.status(201).json({ url: `${base}/t/${token}`, link: safeLink(link) });
};
function safeLink(row) { return { _id: row._id, tokenPrefix: row.tokenPrefix, label: row.label, scope: row.scope, expiresAt: row.expiresAt, revokedAt: row.revokedAt, status: row.revokedAt ? 'revoked' : row.expiresAt <= new Date() ? 'expired' : 'active', accessCount: row.accessCount, lastAccessedAt: row.lastAccessedAt, createdAt: row.createdAt }; }
exports.listMine = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Booking not found.' });
  const owned = await Booking.exists({ _id: req.params.id, rider: req.user._id }); if (!owned) return res.status(404).json({ message: 'Booking not found.' });
  const rows = await TrackingLink.find({ booking: req.params.id }).sort({ createdAt: -1 }).lean(); res.json({ links: rows.map(safeLink) });
};
exports.revokeMine = async (req, res) => {
  const booking = await Booking.exists({ _id: req.params.id, rider: req.user._id }); if (!booking) return res.status(404).json({ message: 'Tracking link not found.' });
  const row = await TrackingLink.findOneAndUpdate({ _id: req.params.linkId, booking: req.params.id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedBy: req.user._id } }, { new: true });
  if (!row) return res.status(404).json({ message: 'Tracking link not found.' }); res.json({ link: safeLink(row) });
};
exports.publicTrack = async (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Vary': 'Origin' });
  if (req.get('origin') === `${req.protocol}://${req.get('host')}`) res.set('Access-Control-Allow-Origin', req.get('origin'));
  const supplied = Buffer.from(hash(req.params.token), 'hex');
  const candidates = await TrackingLink.find({ tokenPrefix: String(req.params.token).slice(0, 6) }).select('+tokenHash').limit(30).lean();
  const row = candidates.find((candidate) => { const expected = Buffer.from(candidate.tokenHash || '', 'hex'); return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied); });
  if (!row || !canUse(row)) return public404(res);
  const booking = await Booking.findById(row.booking).select('reference type scheduledFor overallStatus mode hospital hospitalSnapshot journeyStages').populate('hospital', 'name city').lean();
  if (!booking) return public404(res);
  const duties = await Duty.find({ booking: booking._id }).sort({ legIndex: 1 }).lean();
  const endedAt = booking.overallStatus === 'cancelled'
    ? duties.find((duty) => duty.status === 'cancelled')?.updatedAt || booking.updatedAt
    : ['completed', 'arrived'].includes(booking.overallStatus)
      ? duties.at(-1)?.updatedAt || booking.updatedAt : null;
  const { graceHours } = await rules();
  if (endedAt && Date.now() - new Date(endedAt).getTime() > graceHours * 3600000) return public404(res);
  const snapshot = getTrackingSnapshot({ ...booking, duties });
  await TrackingLink.updateOne({ _id: row._id }, { $inc: { accessCount: 1 }, $set: { lastAccessedAt: new Date() } });
  if (!row.accessCount) await logAdminAction({ actor: row.createdBy, action: 'tracking_link_first_access', targetType: 'TrackingLink', targetId: row._id, reason: `First access for ${row.tokenPrefix}`, after: { tokenPrefix: row.tokenPrefix } });
  const ended = booking.overallStatus === 'cancelled';
  const result = { statusText: ended ? 'This journey has ended' : booking.type === 'scheduled' && booking.overallStatus === 'scheduled' ? `Not started yet, scheduled for ${new Date(booking.scheduledFor).toLocaleString()}` : snapshot.stageLabel, stageLabel: ended ? 'Journey ended' : snapshot.stageLabel, state: ended ? 'ended' : booking.type === 'scheduled' && booking.overallStatus === 'scheduled' ? 'not_started' : snapshot.state, legType: snapshot.legType, progress: snapshot.progress, remainingMinutes: snapshot.remainingMinutes, eta: snapshot.eta, position: row.scope === 'status_eta_map' && snapshot.position ? { ...snapshot.position, lat: Math.round(snapshot.position.lat * 100) / 100, lng: Math.round(snapshot.position.lng * 100) / 100 } : null, route: row.scope === 'status_eta_map' ? snapshot.route.map((p) => ({ lat: Math.round(p.lat * 100) / 100, lng: Math.round(p.lng * 100) / 100 })) : [], pickupCity: city(duties[0]?.pickup?.name), destinationCity: city(duties.at(-1)?.drop?.name), hospitalName: row.showHospitalName ? (booking.hospital?.name || booking.hospitalSnapshot?.name || null) : null, freshness: snapshot.state === 'stale' ? `Location not updated for ${Math.floor((Date.now() - new Date(snapshot.position?.updatedAt || duties[0]?.updatedAt || booking.createdAt).getTime()) / 60000)} min` : 'Position fresh', dataSource: snapshot.dataSource, notice: 'Demo data' };
  res.json(result);
};
exports.adminList = async (req, res) => {
  const filter = {}, status = req.query.status;
  if (status === 'active') Object.assign(filter, { revokedAt: null, expiresAt: { $gt: new Date() } });
  if (status === 'expired') Object.assign(filter, { revokedAt: null, expiresAt: { $lte: new Date() } });
  if (status === 'revoked') filter.revokedAt = { $ne: null };
  if (req.query.booking) filter.booking = req.query.booking;
  const rows = await TrackingLink.find(filter).sort({ createdAt: -1 }).limit(300).populate('booking', 'reference overallStatus').lean();
  const links = await Promise.all(rows.map(async (r) => {
    const duties = await Duty.find({ booking: r.booking?._id }).sort({ legIndex:  1 }).lean();
    const snapshot = getTrackingSnapshot({ duties });
    return { ...safeLink(r), booking: r.booking?.reference || 'Unknown', positionFreshness: snapshot.state === 'fresh' ? 'Position fresh' : snapshot.state === 'stale' ? `Stale since ${staleMinutes()} min` : 'Position not available' };
  }));
  res.json({ links });
};
exports.adminRevoke = async (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
  if (!reason) return res.status(400).json({ message: 'A revoke reason is required.' });
  const row = await TrackingLink.findByIdAndUpdate(req.params.linkId, { $set: { revokedAt: new Date(), revokedBy: req.user._id } }, { new: true });
  if (!row) return res.status(404).json({ message: 'Tracking link not found.' });
  await logAdminAction({ actor: req.user, action: 'tracking_link_revoked', targetType: 'TrackingLink', targetId: row._id, reason, before: { tokenPrefix: row.tokenPrefix }, after: { tokenPrefix: row.tokenPrefix } }); res.json({ link: safeLink(row) });
};
