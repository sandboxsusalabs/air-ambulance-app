const mongoose = require('mongoose');
const Driver = require('../models/Driver');
const AirOperator = require('../models/AirOperator');
const Duty = require('../models/Duty');
const dispatch = require('../services/dispatchService');
const Fleet = require('../models/Fleet');
const realtime = require('../services/realtimeService');
const Booking = require('../models/Booking');

const sendResult = (res, result, status = 200) => {
  if (result?.error) return res.status(result.status || 400).json({ message: result.error });
  return res.status(status).json(result);
};

exports.setDriverOnline = async (req, res) => {
  const driver = await Driver.findOne({ user: req.user._id });
  if (!driver) return res.status(404).json({ message: 'Driver profile not found.' });
  if (driver.currentDutyId) return res.status(409).json({ message: 'Complete your active duty before changing availability.' });
  driver.isOnline = true; driver.isAvailable = true; await driver.save();
  res.json({ driver });
};

exports.setDriverOffline = async (req, res) => {
  const driver = await Driver.findOne({ user: req.user._id });
  if (!driver) return res.status(404).json({ message: 'Driver profile not found.' });
  if (driver.currentDutyId) return res.status(409).json({ message: 'Complete your active duty before going offline.' });
  driver.isOnline = false; driver.isAvailable = false; await driver.save();
  res.json({ driver });
};

exports.updateDriverLocation = async (req, res) => {
  const { lat, lng } = req.body || {};
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return res.status(400).json({ message: 'Provide valid latitude and longitude.' });
  const driver = await Driver.findOneAndUpdate({ user: req.user._id }, { $set: { location: { lat, lng, updatedAt: new Date() } } }, { new: true });
  if (!driver) return res.status(404).json({ message: 'Driver profile not found.' });
  if (driver.currentDutyId) {
    const duty = await Duty.findById(driver.currentDutyId).select('booking legIndex').lean();
    const booking = duty ? await Booking.findById(duty.booking).select('rider').lean() : null;
    if (booking?.rider) realtime.emitToUser(booking.rider, 'driver:location', { bookingId: String(duty.booking), dutyId: String(driver.currentDutyId), legIndex: duty.legIndex, driverId: String(driver._id), location: driver.location });
  }
  res.json({ driver });
};

exports.pendingDriverDuties = async (req, res) => res.json({ duties: await dispatch.listPendingForDriver(req.user) });
exports.activeDriverDuties = async (req, res) => res.json({ duties: await dispatch.listActiveForDriver(req.user) });
exports.pendingOperatorDuties = async (req, res) => res.json({ duties: await dispatch.listPendingForOperator(req.user) });

exports.driverProfile = async (req, res) => {
  const driver = await Driver.findOne({ user: req.user._id }).populate('user', 'name phone');
  if (!driver) return res.status(404).json({ message: 'Driver profile not found.' });
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
  const duties = await Duty.find({ $or: [{ timeline: { $elemMatch: { status: 'accepted', by: req.user._id, at: { $gte: start, $lt: end } } } }, { timeline: { $elemMatch: { status: 'completed', by: req.user._id, at: { $gte: start, $lt: end } } } }, { offers: { $elemMatch: { to: driver._id, kind: 'driver', outcome: 'missed', offeredAt: { $gte: start, $lt: end } } } }],
  }).select('fare timeline offers').lean();
  const statsToday = { accepted: 0, completed: 0, missed: 0, earnings: 0 };
  for (const duty of duties) {
    statsToday.accepted += duty.timeline.some((item) => item.status === 'accepted' && String(item.by) === String(req.user._id) && item.at >= start && item.at < end) ? 1 : 0;
    const completedToday = duty.timeline.some((item) => item.status === 'completed' && String(item.by) === String(req.user._id) && item.at >= start && item.at < end);
    statsToday.completed += completedToday ? 1 : 0;
    if (completedToday) statsToday.earnings += Number(duty.fare || 0);
    statsToday.missed += duty.offers.filter((offer) => String(offer.to) === String(driver._id) && offer.outcome === 'missed' && offer.offeredAt >= start && offer.offeredAt < end).length;
  }
  const activeDuty = driver.currentDutyId ? await Duty.findById(driver.currentDutyId).populate('booking', 'patient').lean() : null;
  res.json({ driver, statsToday, activeDuty });
};

exports.operatorDashboard = async (req, res) => {
  const operator = await AirOperator.findOne({ users: req.user._id }).populate('baseAirports', 'name code city lat lng');
  if (!operator) return res.status(404).json({ message: 'Operator profile not found.' });
  const [fleet, activeDuties] = await Promise.all([
    Fleet.find({ operator: operator._id }).populate('baseAirport', 'name code city').sort({ tailNumber: 1 }).lean(),
    Duty.find({ 'assignedTo.kind': 'operator', 'assignedTo.ref': operator._id, status: { $in: ['accepted', 'en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'in_transit'] } }).populate('booking', 'patient reference').populate('aircraft').sort({ updatedAt: -1 }).limit(10).lean(),
  ]);
  res.json({ operator, fleet, activeDuties });
};

exports.acceptDriverDuty = async (req, res) => sendResult(res, await dispatch.acceptDriver(req.params.id, req.user));
exports.acceptOperatorDuty = async (req, res) => sendResult(res, await dispatch.acceptOperator(req.params.id, req.user, req.body || {}));

exports.declineDuty = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid duty id.' });
  const duty = await Duty.findById(req.params.id).lean();
  if (!duty) return res.status(404).json({ message: 'Duty not found.' });
  let candidate;
  let kind;
  if (req.user.role === 'driver') { kind = 'driver'; candidate = await Driver.findOne({ user: req.user._id }).select('_id').lean(); }
  else if (req.user.role === 'operator') { kind = 'operator'; candidate = await AirOperator.findOne({ users: req.user._id }).select('_id').lean(); }
  if (!candidate) return res.status(403).json({ message: 'Dispatch profile not found.' });
  const current = duty.offers.slice().reverse().find((offer) => offer.outcome === 'pending');
  if (!current || current.kind !== kind || String(current.to) !== String(candidate._id)) return res.status(409).json({ message: 'Duty no longer available' });
  const resolved = await dispatch.finishOffer(req.params.id, { outcome: 'declined', targetId: candidate._id, kind });
  if (!resolved) return res.status(409).json({ message: 'Duty no longer available' });
  res.json({ duty: resolved });
};

exports.updateDutyStatus = async (req, res) => {
  try {
    return sendResult(res, await dispatch.updateDutyStatus(req.params.id, req.user, req.body?.status));
  } catch (error) {
    console.error(`Duty status transition failed (duty ${req.params.id}, status ${req.body?.status || 'missing'}): ${error.stack || error.message}`);
    return res.status(500).json({ message: 'Could not update duty status. The server recorded the transition error.' });
  }
};

exports.manualDispatchLeg3 = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid booking id.' });
  return sendResult(res, await dispatch.manualDispatchLeg3(req.params.id, { allowBeforeTransit: true }));
};

exports.cancelBooking = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid booking id.' });
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 500) return res.status(400).json({ message: 'Please provide a cancellation reason (3 to 500 characters).' });
  return sendResult(res, await dispatch.cancelBooking(req.params.id, req.user, reason));
};

exports.retryDuty = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid duty id.' });
  return sendResult(res, await dispatch.retryUnassignedDuty(req.params.id, req.user));
};
