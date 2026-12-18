const mongoose = require('mongoose');
const config = require('../config/dispatch');
const Duty = require('../models/Duty');
const Booking = require('../models/Booking');
const Driver = require('../models/Driver');
const AirOperator = require('../models/AirOperator');
const Fleet = require('../models/Fleet');
const Airport = require('../models/Airport');
const User = require('../models/User');
const realtime = require('./realtimeService');
const { isPartnerSuspended } = require('./partnerStatusService');
const { getSetting } = require('./settingService');
const { hasExpiredRequiredDocuments } = require('./operatorComplianceService');
const FeasibilityCheck = require('../models/FeasibilityCheck');
async function expiredComplianceBlock(operatorId, aircraftId) { try { return (await getSetting('COMPLIANCE_BLOCK_EXPIRED', false)) === true && await hasExpiredRequiredDocuments(operatorId, aircraftId); } catch (error) { console.warn('Optional compliance check skipped:', error.message); return false; } }

const activeStatuses = ['accepted', 'en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'in_transit'];
const transitions = { accepted: ['en_route_to_pickup'], en_route_to_pickup: ['arrived_pickup'], arrived_pickup: ['patient_onboard'], patient_onboard: ['in_transit'], in_transit: ['completed'] };
const haversineKm = (a, b) => {
  const radians = (degrees) => degrees * Math.PI / 180;
  const dLat = radians(b.lat - a.lat); const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};
const pointAirportCode = (point) => point?.name?.match(/\(([A-Z]{3})\)/)?.[1];

async function getCityForDuty(duty) {
  const code = pointAirportCode(duty.type === 'ground' && duty.legIndex === 1 ? duty.drop : duty.pickup)
    || pointAirportCode(duty.drop) || pointAirportCode(duty.pickup);
  if (code) return (await Airport.findOne({ code }).select('city').lean())?.city || '';
  const booking = await Booking.findById(duty.booking).select('hospital').lean();
  if (booking?.hospital) return (await mongoose.model('Hospital').findById(booking.hospital).select('city').lean())?.city || '';
  return '';
}

async function groundCandidates(duty) {
  const excluded = currentRoundOffers(duty).filter((offer) => offer.kind === 'driver').map((offer) => String(offer.to));
  const city = await getCityForDuty(duty);
  const drivers = await Driver.find({ isOnline: true, isAvailable: true, currentDutyId: null,
    'location.lat': { $gte: -90, $lte: 90 }, 'location.lng': { $gte: -180, $lte: 180 } }).populate('user', '_id').lean();
  const available = drivers.filter((driver) => !excluded.includes(String(driver._id))).map((driver) => ({
    ...driver, distanceKm: haversineKm(duty.pickup, driver.location),
  }));
  let candidates = available.filter((driver) => (city && driver.city.toLowerCase() === city.toLowerCase()) || driver.distanceKm <= config.candidateRadiusKm);
  if (!candidates.length) candidates = available.filter((driver) => driver.distanceKm <= config.expandedRadiusKm);
  return candidates.sort((a, b) => a.distanceKm - b.distanceKm || b.rating - a.rating || a.strikes - b.strikes);
}

async function airCandidates(duty) {
  const excluded = currentRoundOffers(duty).filter((offer) => offer.kind === 'operator').map((offer) => String(offer.to));
  const currentFleet = duty.aircraft ? await Fleet.findById(duty.aircraft).populate('operator').lean() : null;
  const demoPhone = (process.env.DEMO_OPERATOR_PHONE || '9000000003').replace(/[\s()-]/g, '');
  const forceDemo = process.env.DEMO_FORCE_OPERATOR === 'true';
  if (forceDemo && demoPhone) {
    const demoUser = await User.findOne({ phone: demoPhone, role: 'operator' }).select('_id').lean();
    const demoOperator = demoUser ? await AirOperator.findOne({ users: demoUser._id }).lean() : null;
    if (demoOperator && !excluded.includes(String(demoOperator._id)) && !await isPartnerSuspended('operator', demoOperator._id)) {
      const ownAircraft = await Fleet.findOne({ operator: demoOperator._id, status: 'available' }).sort({ tailNumber: 1 }).lean();
      if (ownAircraft && !await expiredComplianceBlock(demoOperator._id, ownAircraft._id)) return [{ operator: demoOperator, aircraft: ownAircraft, forcedDemo: true }];
    }
  }
  const candidates = [];
  if (currentFleet?.operator && !excluded.includes(String(currentFleet.operator._id))) {
    try { if (!await isPartnerSuspended('operator', currentFleet.operator._id) && !await expiredComplianceBlock(currentFleet.operator._id, currentFleet._id)) candidates.push({ operator: currentFleet.operator, aircraft: currentFleet }); } catch (error) { console.warn('Partner suspension check skipped:', error.message); candidates.push({ operator: currentFleet.operator, aircraft: currentFleet }); }
  }
  const departureCode = pointAirportCode(duty.pickup);
  const airport = departureCode ? await Airport.findOne({ code: departureCode }).select('_id').lean() : null;
  const alternatives = airport ? await Fleet.find({ baseAirport: airport._id, status: 'available', operator: { $exists: true, $ne: null } })
    .sort({ tailNumber: 1 }).populate('operator').lean() : [];
  const seen = new Set([...excluded, ...candidates.map((item) => String(item.operator._id))]);
  for (const aircraft of alternatives) {
    const operator = aircraft.operator;
    if (!operator || seen.has(String(operator._id))) continue;
    if (await expiredComplianceBlock(operator._id, aircraft._id)) continue;
    try { if (await isPartnerSuspended('operator', operator._id)) continue; } catch (error) { console.warn('Partner suspension check skipped:', error.message); }
    seen.add(String(operator._id));
    candidates.push({ operator, aircraft });
  }
  if (process.env.DEMO_BOTS === 'true' && demoPhone && !forceDemo) {
    const demoUser = await User.findOne({ phone: demoPhone }).select('_id').lean();
    const demoOperator = demoUser ? await AirOperator.findOne({ users: demoUser._id }).lean() : null;
    const demoAircraft = airport && demoOperator ? await Fleet.findOne({ baseAirport: airport._id, operator: demoOperator._id, status: 'available' }).sort({ tailNumber: 1 }).lean() : null;
    let demoSuspended = false; try { demoSuspended = demoOperator ? await isPartnerSuspended('operator', demoOperator._id) : false; } catch (error) { console.warn('Partner suspension check skipped:', error.message); }
    const demoExpired = demoOperator && demoAircraft ? await expiredComplianceBlock(demoOperator._id, demoAircraft._id) : false;
    if (demoOperator && demoAircraft && !demoSuspended && !demoExpired && !excluded.includes(String(demoOperator._id))) {
      for (let index = candidates.length - 1; index >= 0; index -= 1) {
        if (String(candidates[index].operator._id) === String(demoOperator._id)) candidates.splice(index, 1);
      }
      candidates.unshift({ operator: demoOperator, aircraft: demoAircraft });
    }
  }
  return candidates;
}

function currentRoundOffers(duty) {
  return duty.offers.filter((offer) => !duty.retryAt || offer.offeredAt >= duty.retryAt);
}

async function userIdsForCandidate(kind, id) {
  if (kind === 'driver') {
    const driver = await Driver.findById(id).select('user').lean();
    return driver?.user ? [driver.user] : [];
  }
  const operator = await AirOperator.findById(id).select('users').lean();
  return operator?.users || [];
}

async function emitDutyToParties(duty, event, payload) {
  const booking = await Booking.findById(duty.booking).select('rider').lean();
  if (booking?.rider) realtime.emitToUser(booking.rider, event, payload);
  realtime.emitToAdmins(event, payload);
  for (const offer of duty.offers || []) {
    for (const userId of await userIdsForCandidate(offer.kind, offer.to)) realtime.emitToUser(userId, event, payload);
  }
  if (duty.assignedTo?.ref) {
    for (const userId of await userIdsForCandidate(duty.assignedTo.kind, duty.assignedTo.ref)) realtime.emitToUser(userId, event, payload);
  }
}

function dutyPayload(duty) {
  return { dutyId: String(duty._id), bookingId: String(duty.booking), legIndex: duty.legIndex, type: duty.type, status: duty.status, pickup: duty.pickup, drop: duty.drop, assignedTo: duty.assignedTo, offers: duty.offers };
}

async function calculateBookingStatus(bookingId) {
  const [booking, duties] = await Promise.all([Booking.findById(bookingId).select('status rider type overallStatus scheduleDispatchLockUntil').lean(), Duty.find({ booking: bookingId }).sort({ legIndex: 1 }).select('legIndex type status assignedTo').lean()]);
  if (!booking || !duties.length) return null;
  if (booking.type === 'scheduled' && booking.overallStatus === 'scheduled' && booking.scheduleDispatchLockUntil) return 'scheduled';
  let overallStatus;
  if (booking.status === 'cancelled' || duties.every((duty) => duty.status === 'cancelled')) overallStatus = 'cancelled';
  else if (duties.every((duty) => duty.status === 'completed' || duty.status === 'cancelled')) overallStatus = 'completed';
  else if (duties.some((duty) => duty.type === 'air' && duty.status === 'in_transit')) overallStatus = 'in flight';
  else if (duties.some((duty) => duty.type === 'air' && duty.status === 'completed')) overallStatus = 'arrived';
  else if (duties.some((duty) => duty.status === 'patient_onboard') || duties.some((duty) => duty.legIndex === 1 && duty.status === 'completed')) overallStatus = 'picked up';
  else if (duties.some((duty) => activeStatuses.includes(duty.status) || duty.assignedTo?.ref)) overallStatus = 'driver assigned';
  else overallStatus = 'searching';
  await Booking.updateOne({ _id: bookingId }, { $set: { overallStatus } });
  const updated = await Booking.findById(bookingId).select('_id reference rider overallStatus status totalCost aircraftChanged').lean();
  if (updated) {
    const payload = { booking: updated };
    if (updated.rider) realtime.emitToUser(updated.rider, 'booking:updated', payload);
    realtime.emitToAdmins('booking:updated', payload);
  }
  return overallStatus;
}

async function syncAlternativeAircraft(bookingId, oldFleetId, nextFleet) {
  if (oldFleetId && String(oldFleetId) !== String(nextFleet._id)) {
    await Fleet.updateOne({ _id: oldFleetId, status: 'on_mission' }, { $set: { status: 'available' } });
  }
  await Booking.updateOne({ _id: bookingId }, { $set: { fleetId: nextFleet._id, tailNumber: nextFleet.tailNumber, aircraftChanged: true }, $unset: { aircraft: 1 } });
}

async function revertAircraftChange(bookingId, changedFleetId) {
  const booking = await Booking.findById(bookingId).select('originalFleetId').lean();
  if (!booking?.originalFleetId || String(booking.originalFleetId) === String(changedFleetId)) return;
  const original = await Fleet.findOneAndUpdate({ _id: booking.originalFleetId, status: 'available' }, { $set: { status: 'on_mission' } }, { new: true });
  if (original) await Booking.updateOne({ _id: bookingId }, { $set: { fleetId: original._id, tailNumber: original.tailNumber, aircraftChanged: true }, $unset: { aircraft: 1 } });
}

async function offerNext(dutyId) {
  const now = new Date();
  const duty = await Duty.findOneAndUpdate({ _id: dutyId, status: { $in: ['pending', 'offered'] }, $or: [{ dispatchLockUntil: null }, { dispatchLockUntil: { $lte: now } }] },
    { $set: { dispatchLockUntil: new Date(now.getTime() + config.dispatchLockMs) } }, { new: true });
  if (!duty) return null;
  const lockUntil = duty.dispatchLockUntil;
  if (currentRoundOffers(duty).length >= config.maxAttempts) {
    if (duty.type === 'air' && duty.aircraft) await revertAircraftChange(duty.booking, duty.aircraft);
    const unassigned = await Duty.findOneAndUpdate({ _id: duty._id, dispatchLockUntil: lockUntil }, { $set: { status: 'unassigned' }, $unset: { dispatchLockUntil: 1 }, $push: { timeline: { status: 'unassigned', at: now } } }, { new: true });
    if (unassigned) {
      const payload = dutyPayload(unassigned);
      await emitDutyToParties(unassigned, 'duty:updated', payload);
      await calculateBookingStatus(unassigned.booking);
    }
    return unassigned;
  }

  const candidates = duty.type === 'ground' ? (await groundCandidates(duty)).map((driver) => ({ target: driver._id, kind: 'driver' })) : (await airCandidates(duty)).map(({ operator, aircraft, forcedDemo: forced }) => ({ target: operator._id, kind: 'operator', aircraft, forcedDemo: forced }));
  if (!candidates.length) {
    const previousAircraft = duty.type === 'air' ? duty.aircraft : null;
    const unassigned = await Duty.findOneAndUpdate({ _id: duty._id, dispatchLockUntil: lockUntil }, { $set: { status: 'unassigned' }, $unset: { dispatchLockUntil: 1 }, $push: { timeline: { status: 'unassigned', at: now } } }, { new: true });
    if (unassigned) {
      if (previousAircraft) await revertAircraftChange(unassigned.booking, previousAircraft);
      const payload = dutyPayload(unassigned);
      await emitDutyToParties(unassigned, 'duty:updated', payload);
      await calculateBookingStatus(unassigned.booking);
    }
    return unassigned;
  }

  const candidate = candidates[0];
  const forcedDemo = Boolean(candidate.forcedDemo);
  let offerAircraft = candidate.aircraft?._id;
  if (duty.type === 'air' && offerAircraft && String(offerAircraft) !== String(duty.aircraft)) {
    const reserved = await Fleet.findOneAndUpdate({ _id: offerAircraft, status: 'available' }, { $set: { status: 'on_mission' } }, { new: true });
    if (!reserved) {
      await Duty.updateOne({ _id: duty._id, dispatchLockUntil: lockUntil }, { $unset: { dispatchLockUntil: 1 }, $set: { status: 'pending' } });
      return offerNext(duty._id);
    }
    offerAircraft = reserved._id;
    await syncAlternativeAircraft(duty.booking, duty.aircraft, reserved);
  }
  const expiresAt = new Date(Date.now() + config.offerTimeoutMs[duty.type]);
  const updated = await Duty.findOneAndUpdate({ _id: duty._id, dispatchLockUntil: lockUntil, status: { $in: ['pending', 'offered'] } }, {
    $set: { status: 'offered', ...(offerAircraft ? { aircraft: offerAircraft } : {}) }, $unset: { dispatchLockUntil: 1 },
    $push: { offers: { to: candidate.target, kind: candidate.kind, ...(offerAircraft ? { aircraft: offerAircraft } : {}), ...(forcedDemo ? { forcedDemo: true } : {}), offeredAt: now, expiresAt, outcome: 'pending' }, timeline: { status: 'offered', at: now } },
  }, { new: true });
  if (!updated) {
    if (duty.type === 'air' && offerAircraft && String(offerAircraft) !== String(duty.aircraft)) await Fleet.updateOne({ _id: offerAircraft, status: 'on_mission' }, { $set: { status: 'available' } });
    return null;
  }
  const offer = updated.offers[updated.offers.length - 1];
  const payload = { ...dutyPayload(updated), offer: { to: offer.to, kind: offer.kind, offeredAt: offer.offeredAt, expiresAt: offer.expiresAt, aircraft: offer.aircraft } };
  for (const userId of await userIdsForCandidate(candidate.kind, candidate.target)) realtime.emitToUser(userId, 'duty:offer', payload);
  await emitDutyToParties(updated, 'duty:updated', dutyPayload(updated));
  await calculateBookingStatus(updated.booking);
  return updated;
}

async function dispatchInitial(bookingId) {
  const duties = await Duty.find({ booking: bookingId }).sort({ legIndex: 1 });
  const toDispatch = duties.filter((duty) => (duty.legIndex === 1 || duty.type === 'air') && duty.status === 'pending' && !duty.offers.some((offer) => offer.outcome === 'pending'));
  await Promise.all(toDispatch.map((duty) => offerNext(duty._id)));
}

async function manualDispatchLeg3(bookingId, { allowBeforeTransit = false } = {}) {
  const airDuty = await Duty.findOne({ booking: bookingId, type: 'air', legIndex: 2 });
  const lastGround = await Duty.findOne({ booking: bookingId, legIndex: 3 });
  if (!airDuty || !lastGround) return { error: 'This booking has no air transfer leg.' };
  if (!allowBeforeTransit && airDuty.status !== 'in_transit') return { error: 'Leg 3 becomes dispatchable when the air duty is in_transit.' };
  if (lastGround.status === 'unassigned') {
    await Duty.updateOne({ _id: lastGround._id, status: 'unassigned' }, { $set: { status: 'pending' } });
  } else if (lastGround.status !== 'pending' || lastGround.offers.some((offer) => offer.outcome === 'pending')) return { duty: lastGround };
  return { duty: await offerNext(lastGround._id) };
}

async function applyDriverOutcome(driverId, outcome) {
  if (outcome === 'declined') {
    await Driver.updateOne({ _id: driverId }, { $inc: { 'stats.declined': 1 }, $set: { missesInRow: 0 } });
  } else if (outcome === 'accepted') {
    await Driver.updateOne({ _id: driverId }, { $inc: { 'stats.accepted': 1 }, $set: { missesInRow: 0 } });
  } else {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const driver = await Driver.findById(driverId).select('missesInRow').lean();
      if (!driver) return;
      const reachesStrike = (driver.missesInRow || 0) + 1 >= 3;
      const update = { $inc: { 'stats.missed': 1, ...(reachesStrike ? { strikes: 1 } : {}) }, $set: reachesStrike ? { isOnline: false, isAvailable: false, missesInRow: 0 } : { missesInRow: (driver.missesInRow || 0) + 1 } };
      const streak = driver.missesInRow || 0;
      const streakFilter = streak === 0 ? { $or: [{ missesInRow: 0 }, { missesInRow: { $exists: false } }] } : { missesInRow: streak };
      const result = await Driver.updateOne({ _id: driverId, ...streakFilter }, update);
      if (result.modifiedCount) break;
    }
  }
}

async function finishOffer(dutyId, { outcome, targetId, kind, expiredOnly = false }) {
  const now = new Date();
  const offerMatch = { to: targetId, kind, outcome: 'pending', ...(expiredOnly ? { expiresAt: { $lte: now } } : { expiresAt: { $gt: now } }) };
  const duty = await Duty.findOneAndUpdate({ _id: dutyId, status: 'offered', offers: { $elemMatch: offerMatch } }, {
    $set: { 'offers.$.outcome': outcome, status: 'pending' }, $unset: { assignedTo: 1, dispatchLockUntil: 1 }, $push: { timeline: { status: outcome === 'missed' ? 'offer_missed' : 'offer_declined', at: now } },
  }, { new: true });
  if (!duty) return null;
  if (kind === 'driver') await applyDriverOutcome(targetId, outcome === 'missed' ? 'missed' : 'declined').catch((error) => console.error('Could not update driver stats:', error.message));
  if (kind === 'operator' && outcome !== 'accepted') {
    const current = duty.offers.find((offer) => String(offer.to) === String(targetId) && offer.kind === kind && offer.outcome === outcome);
    if (current?.aircraft) {
      const booking = await Booking.findById(duty.booking).select('originalFleetId').lean();
      if (String(current.aircraft) !== String(booking?.originalFleetId)) await Fleet.updateOne({ _id: current.aircraft, status: 'on_mission' }, { $set: { status: 'available' } });
    }
  }
  const payload = dutyPayload(duty);
  if (outcome === 'missed') {
    for (const userId of await userIdsForCandidate(kind, targetId)) realtime.emitToUser(userId, 'duty:offer_expired', payload);
  }
  await emitDutyToParties(duty, 'duty:updated', payload);
  await offerNext(duty._id);
  return duty;
}

async function resolveAsActor(dutyId, user, outcome) {
  const duty = await Duty.findById(dutyId).lean();
  if (!duty) return { error: 'Duty not found.', status: 404 };
  const kind = duty.type === 'ground' ? 'driver' : 'operator';
  let candidate;
  if (kind === 'driver' && user.role === 'driver') candidate = await Driver.findOne({ user: user._id }).select('_id').lean();
  if (kind === 'operator' && user.role === 'operator') candidate = await AirOperator.findOne({ users: user._id }).select('_id').lean();
  if (!candidate && user.role !== 'admin') return { error: 'You are not the current candidate for this duty.', status: 403 };
  const pending = [...duty.offers].reverse().find((offer) => offer.outcome === 'pending');
  if (!pending || (candidate && (pending.kind !== kind || String(pending.to) !== String(candidate._id)))) return { error: 'Duty no longer available', status: 409 };
  if (outcome === 'declined') {
    const resolved = await finishOffer(dutyId, { outcome, targetId: pending.to, kind: pending.kind });
    return resolved ? { duty: resolved } : { error: 'Duty no longer available', status: 409 };
  }
  return { duty, candidate: candidate || { _id: pending.to }, pending, kind };
}

async function acceptDriver(dutyId, user) {
  const found = await resolveAsActor(dutyId, user, 'accepted');
  if (found.error) return found;
  if (found.kind !== 'driver') return { error: 'This is not a driver duty.', status: 400 };
  const driverId = found.candidate._id;
  const reserved = await Driver.findOneAndUpdate({ _id: driverId, isOnline: true, isAvailable: true, currentDutyId: null }, { $set: { isAvailable: false, currentDutyId: dutyId } }, { new: true });
  if (!reserved) return { error: 'Duty no longer available', status: 409 };
  const now = new Date();
  const duty = await Duty.findOneAndUpdate({ _id: dutyId, status: 'offered', offers: { $elemMatch: { to: driverId, kind: 'driver', outcome: 'pending', expiresAt: { $gt: now } } } }, {
    $set: { status: 'accepted', assignedTo: { kind: 'driver', ref: driverId }, 'offers.$.outcome': 'accepted' }, $push: { timeline: { status: 'accepted', at: now, by: user._id } },
  }, { new: true });
  if (!duty) {
    await Driver.updateOne({ _id: driverId, currentDutyId: dutyId }, { $set: { isAvailable: true }, $unset: { currentDutyId: 1 } });
    return { error: 'Duty no longer available', status: 409 };
  }
  await applyDriverOutcome(driverId, 'accepted');
  await emitDutyToParties(duty, 'duty:updated', dutyPayload(duty));
  await calculateBookingStatus(duty.booking);
  return { duty };
}

async function acceptOperator(dutyId, user, { aircraftId, pilotId }) {
  const found = await resolveAsActor(dutyId, user, 'accepted');
  if (found.error) return found;
  if (found.kind !== 'operator') return { error: 'This is not an air duty.', status: 400 };
  const offer = found.pending;
  if (!mongoose.isValidObjectId(aircraftId) || !mongoose.isValidObjectId(pilotId) || !offer.aircraft) return { error: 'Select an available aircraft and pilot.', status: 400 };
  const offeredFleet = await Fleet.findById(offer.aircraft).select('baseAirport').lean();
  const fleet = await Fleet.findOne({ _id: aircraftId, operator: found.candidate._id, ...(!offer.forcedDemo ? { baseAirport: offeredFleet?.baseAirport } : {}), pilots: { $elemMatch: { _id: pilotId, status: 'available' } }, status: { $in: ['available', 'on_mission'] } });
  if (!fleet) return { error: 'The selected aircraft or pilot is no longer available.', status: 409 };
  const pilot = fleet.pilots.id(pilotId);
  const previousFleetStatus = fleet.status;
  const now = new Date();
  const claimed = await Fleet.findOneAndUpdate({ _id: fleet._id, operator: found.candidate._id, status: { $in: ['available', 'on_mission'] }, pilots: { $elemMatch: { _id: pilotId, status: 'available' } } }, { $set: { status: 'on_mission', 'pilots.$.status': 'on_duty' } }, { new: true });
  if (!claimed) return { error: 'The selected aircraft or pilot is no longer available.', status: 409 };
  const duty = await Duty.findOneAndUpdate({ _id: dutyId, status: 'offered', offers: { $elemMatch: { to: found.candidate._id, kind: 'operator', outcome: 'pending', expiresAt: { $gt: now } } } }, {
    $set: { status: 'accepted', assignedTo: { kind: 'operator', ref: found.candidate._id }, aircraft: claimed._id, pilot: { name: pilot.name, licenseNo: pilot.licenseNo }, 'offers.$.outcome': 'accepted' }, $push: { timeline: { status: 'accepted', at: now, by: user._id } },
  }, { new: true });
  if (!duty) {
    await Fleet.updateOne({ _id: claimed._id, 'pilots._id': pilotId }, { $set: { 'pilots.$.status': 'available', ...(previousFleetStatus === 'available' ? { status: 'available' } : {}) } });
    return { error: 'Duty no longer available', status: 409 };
  }
  const booking = await Booking.findById(duty.booking).select('originalFleetId').lean();
  if (String(offer.aircraft) !== String(claimed._id)) await Fleet.updateOne({ _id: offer.aircraft, status: 'on_mission' }, { $set: { status: 'available' } });
  await Booking.updateOne({ _id: duty.booking }, { $set: { fleetId: claimed._id, tailNumber: claimed.tailNumber, aircraftChanged: Boolean(booking?.originalFleetId && String(booking.originalFleetId) !== String(claimed._id)) } });
  await emitDutyToParties(duty, 'duty:updated', dutyPayload(duty));
  await calculateBookingStatus(duty.booking);
  try { require('./feasibilityService').createForDuty(duty).catch((error) => console.warn('Feasibility checklist creation skipped:', error.message)); } catch (error) { console.warn('Feasibility checklist creation skipped:', error.message); }
  return { duty };
}

async function updateDutyStatus(dutyId, user, status) {
  const duty = await Duty.findById(dutyId).lean();
  if (!duty) return { error: 'Duty not found.', status: 404 };
  if (!transitions[duty.status]?.includes(status)) return { error: `Invalid transition from ${duty.status} to ${status}.`, status: 400 };
  if (!duty.assignedTo?.kind || !duty.assignedTo?.ref) return { error: 'This duty has no valid assignment and cannot change status.', status: 409 };
  if (status === 'completed' && duty.type === 'air' && !duty.aircraft) return { error: 'This air duty has no assigned aircraft and cannot be completed safely.', status: 409 };
  if (user.role !== 'admin') {
    const kind = duty.type === 'ground' ? 'driver' : 'operator';
    const profile = kind === 'driver' ? await Driver.findOne({ user: user._id }).select('_id').lean() : await AirOperator.findOne({ users: user._id }).select('_id').lean();
    if (!profile || duty.assignedTo?.kind !== kind || String(duty.assignedTo.ref) !== String(profile._id)) return { error: 'You are not assigned to this duty.', status: 403 };
  }
  if (duty.type === 'air' && ['en_route_to_pickup', 'in_transit'].includes(status)) {
    try {
      const gateSetting = await getSetting('FEASIBILITY_GATE', 'false');
      if (gateSetting === true || gateSetting === 'true') {
        const cleared = await FeasibilityCheck.exists({ booking: duty.booking, airDuty: duty._id, operator: duty.assignedTo.ref, overall: 'cleared' });
        if (!cleared) return { error: 'Operational feasibility must be marked cleared before this flight status can advance.', status: 409 };
      }
    } catch (error) { console.warn('FEASIBILITY_GATE check skipped:', error.message); }
  }
  const updated = await Duty.findOneAndUpdate({ _id: dutyId, status: duty.status, assignedTo: duty.assignedTo }, { $set: { status }, $push: { timeline: { status, at: new Date(), by: user._id } } }, { new: true });
  if (!updated) return { error: 'Duty no longer available', status: 409 };
  if (status === 'completed' && updated.assignedTo?.kind === 'driver' && updated.assignedTo?.ref) {
    await Driver.updateOne({ _id: updated.assignedTo.ref, currentDutyId: updated._id }, { $inc: { 'stats.completed': 1 }, $set: { isAvailable: true }, $unset: { currentDutyId: 1 } });
  }
  if (status === 'completed' && updated.assignedTo?.kind === 'operator' && updated.aircraft) {
    const fleetUpdate = { $set: { status: 'available' } };
    const pilotLicense = updated.pilot?.licenseNo;
    const pilotName = updated.pilot?.name;
    const arrayFilters = pilotLicense ? [{ 'pilot.licenseNo': pilotLicense }] : pilotName ? [{ 'pilot.name': pilotName, 'pilot.status': 'on_duty' }] : [{ 'pilot.status': 'on_duty' }];
    fleetUpdate.$set['pilots.$[pilot].status'] = 'available';
    await Fleet.updateOne({ _id: updated.aircraft }, fleetUpdate, { arrayFilters });
  }
  await emitDutyToParties(updated, 'duty:updated', dutyPayload(updated));
  await calculateBookingStatus(updated.booking);
  if (updated.type === 'air' && status === 'in_transit') {
    try {
      const leg3Result = await manualDispatchLeg3(updated.booking);
      if (leg3Result?.error) console.error(`Automatic leg 3 dispatch failed for booking ${updated.booking}: ${leg3Result.error}`);
    } catch (error) {
      console.error(`Automatic leg 3 dispatch failed for booking ${updated.booking}: ${error.stack || error.message}`);
    }
  }
  return { duty: updated };
}

async function cancelBooking(bookingId, user, reason) {
  const booking = await Booking.findById(bookingId);
  if (!booking) return { error: 'Booking not found.', status: 404 };
  if (user.role !== 'admin' && String(booking.rider) !== String(user._id)) return { error: 'You cannot cancel this booking.', status: 403 };
  const scheduledBeforeDispatch = booking.type === 'scheduled' && booking.overallStatus === 'scheduled' && !booking.scheduleDispatchLockUntil;
  booking.status = 'cancelled'; booking.overallStatus = 'cancelled'; booking.scheduleDispatchLockUntil = undefined; booking.cancellationReason = reason; await booking.save();
  const duties = await Duty.find({ booking: bookingId, status: { $nin: ['completed', 'cancelled'] } });
  for (const duty of duties) {
    const prior = duty.toObject();
    duty.offers.forEach((offer) => { if (offer.outcome === 'pending') offer.outcome = 'cancelled'; });
    duty.status = 'cancelled'; duty.assignedTo = undefined; duty.dispatchLockUntil = undefined;
    duty.timeline.push({ status: 'cancelled', at: new Date(), by: user._id }); await duty.save();
    if (prior.assignedTo?.kind === 'driver') await Driver.updateOne({ _id: prior.assignedTo.ref, currentDutyId: duty._id }, { $set: { isAvailable: true }, $unset: { currentDutyId: 1 } });
    if (prior.aircraft && !scheduledBeforeDispatch) await Fleet.updateOne({ _id: prior.aircraft }, { $set: { status: 'available', 'pilots.$[].status': 'available' } });
    await emitDutyToParties(prior, 'duty:updated', { ...dutyPayload(prior), status: 'cancelled' });
  }
  const payload = { booking: { _id: booking._id, reference: booking.reference, overallStatus: 'cancelled', status: 'cancelled', cancellationReason: booking.cancellationReason } };
  realtime.emitToUser(booking.rider, 'booking:updated', payload); realtime.emitToAdmins('booking:updated', payload);
  return { booking };
}

async function retryUnassignedDuty(dutyId, user, reason) {
  const duty = await Duty.findById(dutyId);
  if (!duty) return { error: 'Duty not found.', status: 404 };
  const booking = await Booking.findById(duty.booking).select('rider status').lean();
  if (!booking || (user.role !== 'admin' && String(booking.rider) !== String(user._id))) return { error: 'You cannot retry this duty.', status: 403 };
  if (booking.status === 'cancelled') return { error: 'This booking has been cancelled.', status: 409 };
  if (duty.status !== 'unassigned') return { error: 'This duty is not waiting for a retry.', status: 409 };
  const now = new Date();
  const updated = await Duty.findOneAndUpdate({ _id: dutyId, status: 'unassigned' }, { $set: { status: 'pending', retryAt: now }, $push: { timeline: { status: 'retry_requested', at: now, by: user._id } } }, { new: true });
  if (!updated) return { error: 'This duty is not waiting for a retry.', status: 409 };
  await emitDutyToParties(updated, 'duty:updated', dutyPayload(updated));
  const next = await offerNext(updated._id);
  return { duty: next || updated };
}

async function sweepExpiredOffers() {
  const now = new Date();
  const expired = await Duty.find({ status: 'offered', offers: { $elemMatch: { outcome: 'pending', expiresAt: { $lte: now } } } }).select('_id').limit(100).lean();
  for (const item of expired) {
    const duty = await Duty.findOne({ _id: item._id, status: 'offered', offers: { $elemMatch: { outcome: 'pending', expiresAt: { $lte: now } } } }).lean();
    const offer = duty?.offers.slice().reverse().find((row) => row.outcome === 'pending' && row.expiresAt <= now);
    if (!offer) continue;
    await finishOffer(duty._id, { outcome: 'missed', targetId: offer.to, kind: offer.kind, expiredOnly: true });
  }
  const staleLocks = await Duty.find({ status: 'pending', dispatchLockUntil: { $lte: now } }).select('_id').limit(100).lean();
  for (const duty of staleLocks) await offerNext(duty._id);
}

async function listPendingForDriver(user) {
  const driver = await Driver.findOne({ user: user._id }).select('_id').lean();
  if (!driver) return [];
  return Duty.find({ type: 'ground', status: 'offered', offers: { $elemMatch: { to: driver._id, kind: 'driver', outcome: 'pending', expiresAt: { $gt: new Date() } } } }).populate('booking').sort({ updatedAt: -1 });
}
async function listActiveForDriver(user) {
  const driver = await Driver.findOne({ user: user._id }).select('_id currentDutyId').lean();
  if (!driver) return [];
  return Duty.find({ $or: [{ 'assignedTo.kind': 'driver', 'assignedTo.ref': driver._id, status: { $in: activeStatuses } }, ...(driver.currentDutyId ? [{ _id: driver.currentDutyId }] : [])] }).populate('booking').sort({ updatedAt: -1 });
}
async function listPendingForOperator(user) {
  const operator = await AirOperator.findOne({ users: user._id }).select('_id').lean();
  if (!operator) return [];
  return Duty.find({ type: 'air', status: 'offered', offers: { $elemMatch: { to: operator._id, kind: 'operator', outcome: 'pending', expiresAt: { $gt: new Date() } } } }).populate('booking').populate('aircraft').sort({ updatedAt: -1 });
}

module.exports = { dispatchInitial, offerNext, airCandidates, manualDispatchLeg3, finishOffer, acceptDriver, acceptOperator, updateDutyStatus, cancelBooking, retryUnassignedDuty, sweepExpiredOffers, listPendingForDriver, listActiveForDriver, listPendingForOperator, calculateBookingStatus };
