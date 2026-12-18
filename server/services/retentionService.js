const Referral = require('../models/Referral');
const Driver = require('../models/Driver');
const LegalHold = require('../models/LegalHold');
const RetentionPolicy = require('../models/RetentionPolicy');
const RetentionRun = require('../models/RetentionRun');
const Booking = require('../models/Booking');
const User = require('../models/User');
const Quote = require('../models/Quote');
const defaults = require('../seed/privacySeed').policies;

async function policies() {
  for (const item of defaults) await RetentionPolicy.updateOne({ dataClass: item.dataClass }, { $setOnInsert: item }, { upsert: true });
  return RetentionPolicy.find().lean();
}
async function activeHolds() {
  const active = await LegalHold.find({ releasedAt: null }).select('booking user').lean();
  const bookingIds = active.filter((h) => h.booking).map((h) => h.booking);
  const userIds = active.filter((h) => h.user).map((h) => h.user);
  if (userIds.length) bookingIds.push(...await Booking.find({ rider: { $in: userIds } }).distinct('_id'));
  return { bookingIds, userIds };
}
async function run({ apply = false, actor = null, reason = '', scopeBookingIds = null, scopeDriverIds = null, persist = true } = {}) {
  const { bookingIds: holdIds, userIds: heldUserIds } = await activeHolds(); const policyRows = await policies(); const byClass = Object.fromEntries(policyRows.map((p) => [p.dataClass, p]));
  const counts = {};
  const cutoff = (key, fallbackDays) => new Date(Date.now() - (byClass[key]?.retainDays ?? fallbackDays) * 86400000);
  const bookingBounds = { overallStatus: { $in: ['completed', 'cancelled'] }, ...(holdIds.length || scopeBookingIds ? { _id: { ...(holdIds.length ? { $nin: holdIds } : {}), ...(scopeBookingIds ? { $in: scopeBookingIds } : {}) } } : {}) };
  const oldBooking = { ...bookingBounds, createdAt: { $lt: cutoff('booking_identity', 365) } };
  const patientQuery = { ...oldBooking, createdAt: { $lt: cutoff('patient_summary', 365) } };
  const locationQuery = { ...bookingBounds, createdAt: { $lt: cutoff('locations', 30) } };
  const referralQuery = { updatedAt: { $lt: cutoff('referral_messages', 365) }, ...(holdIds.length ? { booking: { $nin: holdIds } } : {}) };
  const quoteQuery = { createdAt: { $lt: cutoff('quote_details', 365) }, ...(holdIds.length ? { booking: { $nin: holdIds } } : {}), ...(heldUserIds.length ? { rider: { $nin: heldUserIds } } : {}) };
  counts.booking_identity = await Booking.countDocuments({ ...oldBooking, 'patient.phone': { $nin: ['', null, 'Removed'] } });
  const oldUsers = { role: 'rider', createdAt: { $lt: cutoff('requester_identity', 365) }, ...(heldUserIds.length ? { _id: { $nin: heldUserIds } } : {}) };
  const protectedUsers = await Booking.distinct('rider', { $or: [{ overallStatus: { $nin: ['completed', 'cancelled'] } }, { createdAt: { $gte: cutoff('requester_identity', 365) } }] });
  if (protectedUsers.length) oldUsers._id = { ...(oldUsers._id || {}), $nin: [...(oldUsers._id?.$nin || []), ...protectedUsers] };
  counts.requester_identity = await User.countDocuments({ ...oldUsers, phone: { $not: /^removed-/ } });
  counts.patient_summary = await Booking.countDocuments({ ...patientQuery, $or: [{ 'patient.condition': { $nin: ['', null, 'Removed'] } }, { 'patient.age': { $ne: null } }] });
  counts.locations = await Booking.countDocuments({ ...locationQuery, $or: [{ 'patient.lat': { $ne: null } }, { 'patient.lng': { $ne: null } }, { 'hospitalSnapshot.lat': { $ne: null } }, { 'hospitalSnapshot.lng': { $ne: null } }] });
  counts.referral_messages = await Referral.countDocuments({ ...referralQuery, $or: [{ 'messages.0': { $exists: true } }, { 'handover.summary': { $nin: ['', null, '[Removed]'] } }] });
  counts.quote_details = await Quote.countDocuments(quoteQuery);
  const driverQuery = { 'location.updatedAt': { $lt: cutoff('driver_location_fixes', 30) }, 'location.lat': { $ne: null }, ...(scopeDriverIds ? { _id: { $in: scopeDriverIds } } : {}), ...(heldUserIds.length ? { user: { $nin: heldUserIds } } : {}) };
  counts.driver_location_fixes = await Driver.countDocuments(driverQuery);
  if (apply) {
    const eligibleBookings = await Booking.find(oldBooking).select('_id').lean(); const eligibleIds = eligibleBookings.map((b) => b._id);
    await User.collection.updateMany({ ...oldUsers, phone: { $not: /^removed-/ } }, [{ $set: { name: 'Removed', phone: { $concat: ['removed-', { $toString: '$_id' }, '@privacy.invalid'] }, tokenVersion: { $add: [{ $ifNull: ['$tokenVersion', 0] }, 1] } } }]);
    await Booking.updateMany({ ...oldBooking, 'patient.phone': { $nin: ['', null, 'Removed'] } }, { $set: { 'patient.name': 'Removed', 'patient.phone': 'Removed' } });
    await Booking.updateMany({ ...patientQuery, $or: [{ 'patient.condition': { $nin: ['', null, 'Removed'] } }, { 'patient.age': { $ne: null } }] }, { $set: { 'patient.condition': 'Removed', 'patient.age': null, 'patient.gender': '', 'patient.attendants': null, 'patient.emergencyLevel': 'stable' } });
    await Booking.updateMany(patientQuery, { $set: { 'rating.comment': 'Removed' } });
    await Booking.collection.updateMany(locationQuery, [{ $set: { 'patient.lat': { $round: ['$patient.lat', 2] }, 'patient.lng': { $round: ['$patient.lng', 2] }, 'hospitalSnapshot.lat': { $round: ['$hospitalSnapshot.lat', 2] }, 'hospitalSnapshot.lng': { $round: ['$hospitalSnapshot.lng', 2] } } }]);
    if (eligibleIds.length) await require('../models/Duty').updateMany({ booking: { $in: eligibleIds } }, { $set: { 'patientInfo.name': 'Removed', 'patientInfo.condition': 'Removed' } });
    const oldLocationBookings = await Booking.find(locationQuery).select('_id').lean();
    if (oldLocationBookings.length) await require('../models/Duty').collection.updateMany({ booking: { $in: oldLocationBookings.map((b) => b._id) } }, [{ $set: { 'pickup.lat': { $round: ['$pickup.lat', 2] }, 'pickup.lng': { $round: ['$pickup.lng', 2] }, 'drop.lat': { $round: ['$drop.lat', 2] }, 'drop.lng': { $round: ['$drop.lng', 2] } } }]);
    await Referral.updateMany(referralQuery, { $set: { messages: [], 'handover.summary': '[Removed]' } });
    await Referral.updateMany(referralQuery, { $set: { 'patientSummary.conditionSummary': 'Removed', 'patientSummary.ageBand': '', 'acceptedPatientDetails.patientName': 'Removed', 'acceptedPatientDetails.attendantContact': 'Removed' } });
    await Quote.updateMany(quoteQuery, { $set: { 'mission.patient.name': 'Removed', 'mission.patient.phone': 'Removed', 'mission.patient.condition': 'Removed', notes: '[Removed]', messages: [] } });
    await Quote.collection.updateMany(quoteQuery, [{ $set: { 'mission.patient.lat': { $round: ['$mission.patient.lat', 2] }, 'mission.patient.lng': { $round: ['$mission.patient.lng', 2] } } }]);
    await Driver.updateMany(driverQuery, { $unset: { 'location.lat': 1, 'location.lng': 1 } });
    // Consent and audit collections are intentionally immutable and never queried for mutation.
  }
  const result = { mode: apply ? 'applied' : 'dry_run', status: 'completed', completedAt: new Date(), counts, reason, actor };
  return persist ? RetentionRun.create(result) : result;
}
async function dailySweep() {
  if (String(process.env.RETENTION_DRY_RUN || 'true').toLowerCase() !== 'true') return null;
  const runKey = `daily:${new Date().toISOString().slice(0, 10)}`;
  try { await RetentionRun.create({ runKey, mode: 'dry_run', status: 'running' }); }
  catch (error) { if (error.code === 11000) return null; throw error; }
  try { const result = await run({ persist: false }); await RetentionRun.updateOne({ runKey }, { $set: { status: 'completed', completedAt: new Date(), counts: result.counts } }); return result; }
  catch (error) { await RetentionRun.updateOne({ runKey }, { $set: { status: 'failed', completedAt: new Date(), error: error.message.slice(0, 300) } }); throw error; }
}
module.exports = { run, dailySweep, policies };
