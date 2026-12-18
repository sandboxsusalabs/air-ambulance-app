const Booking = require('../models/Booking');
const Duty = require('../models/Duty');
const Fleet = require('../models/Fleet');
const Airport = require('../models/Airport');
const Driver = require('../models/Driver');
const AirOperator = require('../models/AirOperator');
const LocationChange = require('../models/LocationChange');
const { calculateJourneyToCoordinates } = require('./journeyService');
const { haversineKm, round } = require('../utils/geo');
const { logAdminAction } = require('./adminAuditService');
const realtime = require('./realtimeService');
const rules = require('../config/pickupChange');

function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function validatePoint(body) {
  const { lat, lng } = body || {};
  if (typeof lat !== 'number' || !Number.isFinite(lat) || typeof lng !== 'number' || !Number.isFinite(lng) || lat < rules.india.minLat || lat > rules.india.maxLat || lng < rules.india.minLng || lng > rules.india.maxLng) fail(400, 'Pickup coordinates must be within India.');
  if (typeof body.address !== 'string' || !body.address.trim() || body.address.length > 300) fail(400, 'A pickup address of at most 300 characters is required.');
  if (body.note != null && (typeof body.note !== 'string' || body.note.length > 500)) fail(400, 'Pickup note must be at most 500 characters.');
  return { lat, lng, address: body.address.trim(), note: String(body.note || '').trim() };
}
async function context(id, user, changing = false) {
  const booking = await Booking.findById(id);
  if (!booking) fail(404, 'Booking not found.');
  const duty = await Duty.findOne({ booking: booking._id, legIndex: 1 });
  if (!duty) fail(404, 'First ground duty not found.');
  let operatorAllowed = false;
  if (user.role === 'operator') {
    const operator = await AirOperator.findOne({ users: user._id }).select('_id').lean();
    operatorAllowed = Boolean(operator && (await Duty.exists({ _id: { $in: booking.duties }, assignedTo: { kind: 'operator', ref: operator._id } })));
  }
  const driverAllowed = user.role === 'driver' && duty.assignedTo?.kind === 'driver' && String((await Driver.findOne({ user: user._id }).select('_id').lean())?._id) === String(duty.assignedTo.ref);
  const allowed = user.role === 'admin' || String(booking.rider) === String(user._id) || driverAllowed || operatorAllowed;
  if (!allowed) fail(403, 'You are not authorised to access this pickup.');
  if (changing && !['admin', 'rider', 'driver', 'operator'].includes(user.role)) fail(403, 'You cannot change this pickup.');
  if (changing && duty.status === 'patient_onboard' || changing && ['in_transit', 'completed', 'cancelled'].includes(duty.status)) fail(409, 'Pickup changes are closed after the patient is onboard.');
  if (changing && (await LocationChange.countDocuments({ booking: booking._id, decisionFor: { $exists: false } })) >= rules.maxChanges) fail(409, 'This booking has reached its limit of 3 pickup changes.');
  return { booking, duty };
}
async function estimate(booking, duty, point) {
  const aircraftId = booking.fleetId || booking.aircraft;
  const fleet = aircraftId ? await Fleet.findById(aircraftId).lean() : null;
  const airports = booking.mode === 'air' ? await Airport.find().lean() : [];
  const nearest = airports.map((airport) => ({ ...airport, distance: haversineKm(point.lat, point.lng, airport.lat, airport.lng) })).sort((a, b) => a.distance - b.distance)[0] || null;
  const pricing = require('../../shared/journeyPricing.json');
  let roadKm = nearest ? nearest.distance : haversineKm(point.lat, point.lng, duty.drop.lat, duty.drop.lng);
  let stage = { distance: round(roadKm), time: round(roadKm / pricing.groundSpeedKmph * 60), cost: Math.round(roadKm * pricing.groundRatePerKm) + pricing.groundBaseFee };
  if (fleet && nearest) {
    try {
      const hospital = booking.hospitalSnapshot || await require('../models/Hospital').findById(booking.hospital).lean();
      if (hospital) {
        const journey = await calculateJourneyToCoordinates({ lat: point.lat, lng: point.lng, destination: hospital, aircraft: { ...fleet, baseAirport: nearest._id, status: undefined }, departureAirportId: String(nearest._id) });
        stage = journey.stages[0];
      }
    } catch { /* Keep a deterministic local estimate if the existing journey helper cannot price this pickup. */ }
  }
  return { estimate: { distance: Number(stage.distance) || 0, time: Number(stage.time) || 0, groundCost: Number(stage.cost) || 0 }, airport: nearest ? { id: nearest._id, name: nearest.name, code: nearest.code } : null };
}
async function preview(id, user, body) {
  const { booking, duty } = await context(id, user);
  const point = validatePoint(body);
  const beforePoint = { lat: duty.pickup.lat, lng: duty.pickup.lng };
  const [before, after] = await Promise.all([estimate(booking, duty, beforePoint), estimate(booking, duty, point)]);
  return { distanceMovedKm: round(haversineKm(beforePoint.lat, beforePoint.lng, point.lat, point.lng)), estimatesBefore: before.estimate, estimatesAfter: after.estimate, airportBefore: before.airport, airportAfter: after.airport, airportChanged: String(before.airport?.id || '') !== String(after.airport?.id || '') };
}
async function currentPickup(id, user) { const { booking, duty } = await context(id, user); return { bookingId: booking._id, pickup: duty.pickup }; }
async function apply(change, booking, duty, user) {
  duty.pickup = { name: change.new.address, lat: change.new.lat, lng: change.new.lng, note: change.new.note };
  duty.distanceKm = change.estimatesAfter?.distance ?? duty.distanceKm;
  duty.durationMin = change.estimatesAfter?.time ?? duty.durationMin;
  duty.fare = change.estimatesAfter?.groundCost ?? duty.fare;
  duty.timeline.push({ status: duty.status, at: new Date(), by: user._id });
  await duty.save();
  booking.patient.lat = change.new.lat; booking.patient.lng = change.new.lng; booking.patient.pickupAddress = change.new.address; booking.patient.pickupNote = change.new.note;
  booking.totalCost = Math.max(0, Number(booking.totalCost || 0) - Number(change.estimatesBefore?.groundCost || 0) + Number(change.estimatesAfter?.groundCost || 0));
  booking.journeyStages[0].distance = duty.distanceKm; booking.journeyStages[0].time = duty.durationMin; booking.journeyStages[0].cost = duty.fare;
  await booking.save();
  realtime.emitToUser(booking.rider, 'duty:updated', { bookingId: String(booking._id), duty: duty.toObject(), pickupChanged: true });
  realtime.emitToAdmins('duty:updated', { bookingId: String(booking._id), duty: duty.toObject(), pickupChanged: true });
  if (duty.assignedTo?.kind === 'driver') {
    const driver = await Driver.findById(duty.assignedTo.ref).populate('user', '_id').lean();
    realtime.emitToUser(driver?.user?._id, 'duty:updated', { duty: duty.toObject(), pickupChanged: true, locationChange: change.toObject?.() || change });
  }
}
async function create(id, user, body, ip) {
  const { booking, duty } = await context(id, user, true);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason || reason.length > 500) fail(400, 'A reason of at most 500 characters is required.');
  const point = validatePoint(body);
  const previewResult = await preview(id, user, body);
  const sameCity = (String(duty.pickup.name || '').split(',').slice(-2).join(',').trim().toLowerCase() === point.address.split(',').slice(-2).join(',').trim().toLowerCase());
  const needsReview = previewResult.distanceMovedKm > rules.autoApplyWithinKm || previewResult.airportChanged || !sameCity;
  const change = await LocationChange.create({ booking: booking._id, duty: duty._id, changedBy: { user: user._id, role: user.role }, old: { lat: duty.pickup.lat, lng: duty.pickup.lng, address: duty.pickup.name, note: duty.pickup.note || '' }, new: point, distanceMovedKm: previewResult.distanceMovedKm, reason, estimatesBefore: previewResult.estimatesBefore, estimatesAfter: previewResult.estimatesAfter, airportBefore: previewResult.airportBefore, airportAfter: previewResult.airportAfter, status: needsReview ? 'pending_review' : 'applied' });
  await logAdminAction({ actor: user, action: 'booking.pickup_change', targetType: 'Booking', targetId: booking._id, reason, before: change.old.toObject?.() || change.old, after: { ...point, status: change.status }, ip });
  if (needsReview) realtime.emitToAdmins('pickup-change:pending', { change: change.toObject(), warning: previewResult.airportChanged ? 'Departure airport changed. Aircraft and flight leg need manual review.' : '' });
  else await apply(change, booking, duty, user);
  return { change, preview: { ...previewResult, requiresApproval: needsReview, reason: needsReview ? (previewResult.airportChanged ? 'Departure airport changed; manual aircraft review is required.' : 'This pickup move needs admin approval.') : '' } };
}
async function pending() { const decisions = await LocationChange.find({ decisionFor: { $exists: true } }).distinct('decisionFor'); return LocationChange.find({ status: 'pending_review', _id: { $nin: decisions }, decisionFor: { $exists: false } }).populate('booking', 'reference patient.name').sort({ at: 1 }).lean(); }
async function review(id, user, action, reason, ip) {
  const change = await LocationChange.findById(id);
  if (!change || change.status !== 'pending_review') fail(404, 'Pending pickup change not found.');
  if (!['approved', 'rejected'].includes(action)) fail(400, 'Choose approve or reject.');
  if (typeof reason !== 'string' || reason.trim().length < 3 || reason.length > 500) fail(400, 'A review reason is required (3 to 500 characters).');
  if (await LocationChange.exists({ decisionFor: change._id })) fail(409, 'This pickup change has already been reviewed.');
  const booking = await Booking.findById(change.booking); const duty = await Duty.findById(change.duty);
  const decision = await LocationChange.create({ booking: change.booking, duty: change.duty, decisionFor: change._id, changedBy: change.changedBy, old: change.old, new: change.new, distanceMovedKm: change.distanceMovedKm, reason: change.reason, estimatesBefore: change.estimatesBefore, estimatesAfter: change.estimatesAfter, airportBefore: change.airportBefore, airportAfter: change.airportAfter, status: action, reviewedBy: user._id, reviewReason: reason.trim() });
  await logAdminAction({ actor: user, action: `booking.pickup_change.${action}`, targetType: 'LocationChange', targetId: decision._id, reason: reason.trim(), before: { status: 'pending_review' }, after: { status: action, decisionFor: change._id }, ip });
  if (action === 'approved') await apply(decision, booking, duty, user);
  else realtime.emitToUser(change.changedBy.user, 'pickup-change:rejected', { changeId: change._id, reason: decision.reviewReason });
  return decision;
}
module.exports = { preview, create, pending, review, currentPickup };
