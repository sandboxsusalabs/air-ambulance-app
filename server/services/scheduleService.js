const Booking = require('../models/Booking');
const Duty = require('../models/Duty');
const Fleet = require('../models/Fleet');
const Airport = require('../models/Airport');
const config = require('../config/scheduling');
const dispatch = require('./dispatchService');

async function selectAvailableScheduledAircraft(bookingId) {
  const airDuty = await Duty.findOne({ booking: bookingId, type: 'air', legIndex: 2 });
  if (!airDuty?.aircraft) return;
  const current = await Fleet.findById(airDuty.aircraft).select('status').lean();
  if (current?.status === 'available') return;
  const code = airDuty.pickup?.name?.match(/\(([A-Z]{3})\)/)?.[1];
  const airport = code ? await Airport.findOne({ code }).select('_id').lean() : null;
  const alternative = airport ? await Fleet.findOne({ baseAirport: airport._id, status: 'available', operator: { $exists: true, $ne: null } }).sort({ tailNumber: 1 }).lean() : null;
  if (alternative) {
    await Duty.updateOne({ _id: airDuty._id, status: 'pending' }, { $set: { aircraft: alternative._id } });
    await Booking.updateOne({ _id: bookingId }, { $set: { fleetId: alternative._id, tailNumber: alternative.tailNumber, aircraftChanged: true }, $unset: { aircraft: 1 } });
  } else {
    await Duty.updateOne({ _id: airDuty._id, status: 'pending' }, { $unset: { aircraft: 1 } });
  }
}

async function startScheduledBooking(bookingId, { force = false } = {}) {
  const now = new Date();
  const cutoff = force ? new Date(8_640_000_000_000_000) : new Date(now.getTime() + config.dispatchLeadMinutes * 60_000);
  const booking = await Booking.findOneAndUpdate({
    _id: bookingId,
    type: 'scheduled',
    overallStatus: 'scheduled',
    scheduledFor: { $lte: cutoff },
    $or: [{ scheduleDispatchLockUntil: null }, { scheduleDispatchLockUntil: { $exists: false } }, { scheduleDispatchLockUntil: { $lte: now } }],
  }, { $set: { scheduleDispatchLockUntil: new Date(now.getTime() + config.scheduleLockMs) } }, { new: true });
  if (!booking) return false;
  const lockUntil = booking.scheduleDispatchLockUntil;
  try {
    await selectAvailableScheduledAircraft(booking._id);
    await dispatch.dispatchInitial(booking._id);
    await Booking.updateOne({ _id: booking._id, overallStatus: 'scheduled', scheduleDispatchLockUntil: lockUntil }, {
      $set: { overallStatus: 'searching', status: 'dispatched' }, $unset: { scheduleDispatchLockUntil: 1 },
    });
    await dispatch.calculateBookingStatus(booking._id);
    return true;
  } catch (error) {
    console.error(`Scheduled dispatch failed for booking ${booking._id}:`, error.message);
    await Booking.updateOne({ _id: booking._id, scheduleDispatchLockUntil: lockUntil }, { $unset: { scheduleDispatchLockUntil: 1 } });
    throw error;
  }
}

async function sweepScheduledBookings() {
  const dueAt = new Date(Date.now() + config.dispatchLeadMinutes * 60_000);
  const due = await Booking.find({ type: 'scheduled', overallStatus: 'scheduled', scheduledFor: { $lte: dueAt } }).select('_id').limit(100).lean();
  for (const booking of due) await startScheduledBooking(booking._id).catch((error) => console.error('Scheduled booking sweep failed:', error.message));
}

module.exports = { startScheduledBooking, sweepScheduledBookings };
