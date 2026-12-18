const { randomUUID } = require('crypto');
const mongoose = require('mongoose');
const Quote = require('../models/Quote');
const Booking = require('../models/Booking');
const FareRecord = require('../models/FareRecord');
const PricingRule = require('../models/PricingRule');
const Fleet = require('../models/Fleet');
const AirOperator = require('../models/AirOperator');
const Duty = require('../models/Duty');
const Airport = require('../models/Airport');
const { calculateJourney, calculateJourneyToCoordinates } = require('./journeyService');
const { calculateFare } = require('./fareCalculation');
const fareConfig = require('../config/fare');
const pricing = require('../../shared/journeyPricing.json');
const realtime = require('./realtimeService');
const { isPartnerSuspended } = require('./partnerStatusService');
const { getSetting } = require('./settingService');
const { hasExpiredRequiredDocuments } = require('./operatorComplianceService');
const consentService = require('./consentService');

const defaultCancellationTerms = 'Cancellation terms will be confirmed by the operator before acceptance.';
const defaultPaymentTerms = 'No payment is due until the quote is accepted and the operator confirms the mission.';
const allowedValidityHours = [2, 6, 12, 24];
const addOnLabels = { pickup_ground_ambulance: 'Pickup ground ambulance', destination_ground_ambulance: 'Destination ground ambulance' };
const actorId = (user) => user?._id || null;
const sameId = (a, b) => String(a?._id || a || '') === String(b?._id || b || '');

function fail(status, message) { const error = new Error(message); error.status = status; throw error; }
function validTextList(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 30 || value.some((item) => typeof item !== 'string' || !item.trim() || item.length > 240)) fail(400, `${label} must be a list of up to 30 text items (240 characters each).`);
  return value.map((item) => item.trim());
}
function requireText(value, label, max = 2000) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(400, `${label} is required and must be at most ${max} characters.`);
  return value.trim();
}

async function validateMission(body, rider) {
  const patient = body?.patient;
  if (body?.mode !== 'air' || body?.type === 'scheduled') fail(400, 'Quote requests are currently available for air ambulance requests booked now.');
  if (!patient || typeof patient !== 'object') fail(400, 'Patient details are required.');
  const age = patient.age === '' || patient.age == null ? undefined : Number(patient.age);
  const attendants = patient.attendants === undefined ? 1 : Number(patient.attendants);
  const lat = Number(patient.lat); const lng = Number(patient.lng);
  if (typeof patient.name !== 'string' || !patient.name.trim() || patient.name.length > 120
    || typeof patient.phone !== 'string' || !/^[+\d][\d\s()-]{6,18}$/.test(patient.phone.trim())
    || typeof patient.condition !== 'string' || !patient.condition.trim() || patient.condition.length > 500
    || !Number.isInteger(attendants) || attendants < 1 || attendants > 8
    || !['critical', 'urgent', 'stable'].includes(patient.emergencyLevel)
    || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180
    || !Number.isFinite(new Date(patient.pickupTime).getTime())
    || (age !== undefined && (!Number.isInteger(age) || age < 0 || age > 120))) fail(400, 'Provide valid patient details, location, pickup time, emergency level, age and attendants.');
  if (!mongoose.isValidObjectId(body.aircraftId || body.fleetId)) fail(400, 'A valid selected aircraft is required.');
  const hospitalSnapshot = body.hospitalSnapshot;
  const hospitalId = mongoose.isValidObjectId(body.hospitalId) ? body.hospitalId : null;
  if (!hospitalId && (!hospitalSnapshot || typeof hospitalSnapshot.name !== 'string' || !hospitalSnapshot.name.trim()
    || !Number.isFinite(Number(hospitalSnapshot.lat)) || Number(hospitalSnapshot.lat) < -90 || Number(hospitalSnapshot.lat) > 90
    || !Number.isFinite(Number(hospitalSnapshot.lng)) || Number(hospitalSnapshot.lng) < -180 || Number(hospitalSnapshot.lng) > 180)) fail(400, 'A valid destination hospital is required.');
  const requestedAddOns = body.addOns === undefined ? [] : body.addOns;
  if (!Array.isArray(requestedAddOns) || requestedAddOns.length > 2) fail(400, 'At most two ground ambulance add-ons may be requested.');
  const addOnKeys = [...new Set(requestedAddOns.map((item) => typeof item === 'string' ? item : item?.key))];
  if (addOnKeys.some((key) => !Object.hasOwn(addOnLabels, key))) fail(400, 'An add-on type is not supported.');
  let missionTypeFields;
  try { missionTypeFields = await require('../config/missionTypes').validateMission(body.missionType, body.missionDetails); }
  catch (error) { throw error; }
  return {
    rider: rider._id,
    patient: { name: patient.name.trim(), age, gender: typeof patient.gender === 'string' ? patient.gender.trim().slice(0, 40) : '', phone: patient.phone.trim(), condition: patient.condition.trim(), attendants, pickupTime: new Date(patient.pickupTime), emergencyLevel: patient.emergencyLevel, lat, lng },
    hospitalId,
    hospitalSnapshot: hospitalId ? null : { name: hospitalSnapshot.name.trim(), type: hospitalSnapshot.type === 'general' ? 'general' : 'specialised', speciality: String(hospitalSnapshot.speciality || '').slice(0, 100), lat: Number(hospitalSnapshot.lat), lng: Number(hospitalSnapshot.lng), phone: String(hospitalSnapshot.phone || '').slice(0, 40) },
    fleetId: body.fleetId || body.aircraftId,
    departureAirportId: body.departureAirportId,
    arrivalAirportId: body.arrivalAirportId,
    addOnKeys,
    missionTypeFields,
  };
}

async function getJourney(mission, fleetId) {
  const fleet = await Fleet.findById(fleetId).populate('operator').lean();
  if (!fleet || !fleet.operator) fail(409, 'The selected aircraft is not assigned to an operator.');
  if (fleet.status !== 'available') fail(409, 'The selected aircraft is no longer available.');
  const destination = mission.hospitalSnapshot || undefined;
  const journey = mission.hospitalId
    ? await calculateJourney({ lat: mission.patient.lat, lng: mission.patient.lng, hospitalId: mission.hospitalId, aircraftId: fleet._id, departureAirportId: mission.departureAirportId, arrivalAirportId: mission.arrivalAirportId })
    : await calculateJourneyToCoordinates({ lat: mission.patient.lat, lng: mission.patient.lng, destination, aircraftId: fleet._id, departureAirportId: mission.departureAirportId, arrivalAirportId: mission.arrivalAirportId });
  return { fleet, journey };
}

function missionSnapshot(mission, fleet, journey) {
  const departure = journey.airports?.pickup;
  const arrival = journey.airports?.hospital;
  return {
    patient: mission.patient,
    mode: 'air', type: 'instant',
    hospital: journey.hospital?._id || mission.hospitalId || null,
    hospitalSnapshot: mission.hospitalSnapshot || { name: journey.hospital?.name || 'Hospital', type: journey.hospital?.type || 'specialised', speciality: journey.hospital?.speciality || '', lat: journey.hospital?.lat, lng: journey.hospital?.lng, phone: journey.hospital?.phone || '' },
    fleet: fleet._id, tailNumber: fleet.tailNumber,
    aircraftCategory: fleet.aircraftType,
    journeyStages: journey.stages,
    airports: { departure: departure ? { name: `${departure.name} (${departure.code})`, lat: departure.lat, lng: departure.lng } : null, arrival: arrival ? { name: `${arrival.name} (${arrival.code})`, lat: arrival.lat, lng: arrival.lng } : null },
    distanceKm: Number(journey.stages?.[1]?.distance || 0),
    flightHours: Number(journey.stages?.[1]?.time || 0) / 60,
    addOnKeys: mission.addOnKeys,
    assumptions: ['Operator-entered aircraft charge; availability is confirmed by the operator.', fareConfig.gstFinanceNote],
    departureAirportId: departure?._id || mission.departureAirportId,
    arrivalAirportId: arrival?._id || mission.arrivalAirportId,
  };
}

function ruleMatches(rule, mission) {
  if (rule.aircraftCategory && rule.aircraftCategory !== mission.aircraftCategory) return false;
  if (rule.distanceBand?.minKm != null && mission.distanceKm < rule.distanceBand.minKm) return false;
  if (rule.distanceBand?.maxKm != null && mission.distanceKm >= rule.distanceBand.maxKm) return false;
  const from = mission.airports.departure?.name?.match(/\(([A-Z]{3})\)/)?.[1];
  const to = mission.airports.arrival?.name?.match(/\(([A-Z]{3})\)/)?.[1];
  if (rule.routeFrom && rule.routeFrom !== from) return false;
  if (rule.routeTo && rule.routeTo !== to) return false;
  return true;
}

async function matchingRule(mission) {
  const rules = await PricingRule.find({ active: true }).sort({ version: -1 }).lean();
  return rules.find((rule) => rule.name !== 'Default' && ruleMatches(rule, mission)) || rules.find((rule) => rule.name === 'Default') || null;
}

async function fareForQuote(quote, operatorCharge) {
  const rule = await matchingRule(quote.mission);
  if (!rule) fail(503, 'Pricing rules are unavailable. Contact administration.');
  const addOns = quote.mission.addOnKeys.map((key) => ({ key, label: addOnLabels[key] }));
  const gstRate = process.env.FARE_GST_RATE == null ? fareConfig.defaultGstRate : Number(process.env.FARE_GST_RATE);
  const calculation = calculateFare({ stage: 'confirmed', operatorQuote: operatorCharge, distanceKm: quote.mission.distanceKm, flightHours: quote.mission.flightHours, rule, addOns, gstRate });
  const fareRecord = await FareRecord.create({
    ...(quote.bookingRef ? { bookingRef: quote.bookingRef } : {}),
    inputs: { route: { fromAirport: quote.mission.airports.departure?.name?.match(/\(([A-Z]{3})\)/)?.[1] || '', toAirport: quote.mission.airports.arrival?.name?.match(/\(([A-Z]{3})\)/)?.[1] || '' }, distanceKm: quote.mission.distanceKm, flightHours: quote.mission.flightHours, aircraftCategory: quote.mission.aircraftCategory, aircraftId: String(quote.mission.fleet), missionType: 'air ambulance quote' },
    ruleId: rule._id, ruleVersion: rule.version, ...calculation, status: 'quoted',
  });
  return { calculation, fareRecord };
}

function customerView(quote) {
  const value = quote.toObject ? quote.toObject() : quote;
  return {
    _id: value._id, requestRef: value.requestRef, bookingRef: value.bookingRef || '', booking: value.booking || null, missionType: value.missionType || '', missionDetails: value.missionDetails || {}, needsOpsReview: Boolean(value.needsOpsReview), aircraftPositioningMinutes: value.aircraftPositioningMinutes,
    status: value.status, createdAt: value.createdAt, updatedAt: value.updatedAt, validUntil: value.validUntil, termsVersion: value.termsVersion,
    mission: value.mission, airFare: value.customerAirFare == null ? null : { label: 'Consolidated air ambulance fare', amount: value.customerAirFare },
    addOns: value.addOns || [], taxes: value.taxes || null, total: value.customerTotal,
    inclusions: value.inclusions || [], exclusions: value.exclusions || [], cancellationTerms: value.cancellationTerms || '', paymentTerms: value.paymentTerms || '',
    notes: value.notes || '', messages: value.messages || [], revisions: value.revisions || [], timeline: value.timeline || [], acceptedAt: value.acceptedAt,
    estimateLabel: value.status === 'quoted' || value.status === 'revised' || value.status === 'accepted' ? 'Confirmed operator quote' : 'Estimate pending operator confirmation',
    assumptions: value.mission?.assumptions || [],
  };
}

function operatorView(quote) {
  const value = quote.toObject ? quote.toObject() : quote;
  return { _id: value._id, requestRef: value.requestRef, status: value.status, createdAt: value.createdAt, validUntil: value.validUntil, missionType: value.missionType || '', missionDetails: value.missionDetails || {}, needsOpsReview: Boolean(value.needsOpsReview), aircraftPositioningMinutes: value.aircraftPositioningMinutes, mission: value.mission, operatorCharge: value.operatorCharge, inclusions: value.inclusions || [], exclusions: value.exclusions || [], cancellationTerms: value.cancellationTerms || defaultCancellationTerms, paymentTerms: value.paymentTerms || defaultPaymentTerms, notes: value.notes || '', messages: value.messages || [], revisions: (value.revisions || []).map(({ at, reason, termsVersion }) => ({ at, reason, termsVersion })), timeline: value.timeline || [] };
}

function adminView(quote) {
  const value = quote.toObject ? quote.toObject() : quote;
  return { ...value, operatorCharge: quote.operatorCharge ?? value.operatorCharge, aeromedShare: value.fareRecord?.aeromedShare };
}

async function emitQuote(quote, { activity, actorRole, newRequest = false } = {}) {
  const payload = { quoteId: String(quote._id), requestRef: quote.requestRef, status: quote.status, activity, actorRole };
  realtime.emitToUser(quote.rider, 'quote:updated', { ...payload, quote: customerView(quote) });
  const operator = await AirOperator.findById(quote.operator).select('users').lean();
  for (const userId of operator?.users || []) {
    realtime.emitToUser(userId, 'quote:updated', { ...payload, quote: operatorView(quote) });
    if (newRequest) realtime.emitToUser(userId, 'quote:new', { ...payload, quote: operatorView(quote) });
  }
  realtime.emitToAdmins('quote:updated', payload);
}

async function createQuoteRequests(body, rider) {
  const consentCheck = await consentService.validatePayload(body?.consent, rider?._id);
  if (consentCheck.error) fail(400, consentCheck.error);
  const mission = await validateMission(body, rider);
  const { fleet: selectedFleet, journey: selectedJourney } = await getJourney(mission, mission.fleetId);
  const departureId = selectedFleet.baseAirport;
  const candidates = [{ fleet: selectedFleet, operator: selectedFleet.operator }];
  try { if ((await getSetting('COMPLIANCE_BLOCK_EXPIRED', false)) === true && await hasExpiredRequiredDocuments(selectedFleet.operator._id, selectedFleet._id)) candidates.length = 0; } catch (error) { console.warn('Optional compliance check skipped:', error.message); }
  try { if (await isPartnerSuspended('operator', selectedFleet.operator?._id)) candidates.length = 0; } catch (error) { console.warn('Partner suspension check skipped:', error.message); }
  const otherFleet = await Fleet.find({ baseAirport: departureId, status: 'available', operator: { $exists: true, $ne: null }, _id: { $ne: selectedFleet._id } }).populate('operator').sort({ tailNumber: 1 }).lean();
  const operators = new Set([String(selectedFleet.operator._id)]);
  for (const fleet of otherFleet) {
    if (!fleet.operator || operators.has(String(fleet.operator._id))) continue;
    try { if ((await getSetting('COMPLIANCE_BLOCK_EXPIRED', false)) === true && await hasExpiredRequiredDocuments(fleet.operator._id, fleet._id)) continue; } catch (error) { console.warn('Optional compliance check skipped:', error.message); }
    try { if (await isPartnerSuspended('operator', fleet.operator._id)) continue; } catch (error) { console.warn('Partner suspension check skipped:', error.message); }
    operators.add(String(fleet.operator._id));
    candidates.push({ fleet, operator: fleet.operator });
    if (candidates.length === 3) break;
  }
  const requestRef = `QR-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
  if (!candidates.length) return [];
  await consentService.recordConsent(body.consent, { quoteRef: requestRef }, rider);
  const responseTargetMinutes = Math.max(1, Math.min(1440, Number(await getSetting('quote.responseTargetMinutes', 15)) || 15));
  const configuredCancellation = await getSetting('quote.defaultCancellationTerms', defaultCancellationTerms);
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const quotes = [];
  for (const candidate of candidates) {
    const journey = sameId(candidate.fleet._id, selectedFleet._id) ? selectedJourney : (await getJourney(mission, candidate.fleet._id)).journey;
    const quote = await Quote.create({
      requestRef, rider: rider._id, operator: candidate.operator._id, fleet: candidate.fleet._id,
      ...mission.missionTypeFields,
      validUntil: expires, cancellationTerms: configuredCancellation, paymentTerms: defaultPaymentTerms,
      responseTargetMinutes,
      mission: missionSnapshot(mission, candidate.fleet, journey),
      timeline: [{ status: 'requested', at: new Date(), by: rider._id }],
    });
    quotes.push(quote);
    await emitQuote(quote, { newRequest: true, activity: 'new_request', actorRole: 'rider' });
  }
  return quotes.map(customerView);
}

async function quoteSettings() {
  return { validityOptions: await getSetting('quote.defaultValidityOptions', allowedValidityHours), cancellationTerms: await getSetting('quote.defaultCancellationTerms', defaultCancellationTerms), responseTargetMinutes: await getSetting('quote.responseTargetMinutes', 15) };
}

async function quoteForRider(id, riderId) {
  if (!mongoose.isValidObjectId(id)) fail(400, 'Invalid quote id.');
  const quote = await Quote.findOne({ _id: id, rider: riderId });
  if (!quote) fail(404, 'Quote not found.');
  return quote;
}

async function quoteForOperator(id, userId) {
  if (!mongoose.isValidObjectId(id)) fail(400, 'Invalid quote id.');
  const operator = await AirOperator.findOne({ users: userId }).select('_id').lean();
  if (!operator) fail(403, 'Operator profile not found.');
  const quote = await Quote.findOne({ _id: id, operator: operator._id }).select('+operatorCharge');
  if (!quote) fail(404, 'Quote request not found for this operator.');
  return quote;
}

async function ensureNotExpired(quote) {
  if (quote.validUntil && new Date(quote.validUntil).getTime() <= Date.now() && ['requested', 'quoted', 'revised'].includes(quote.status)) {
    quote.status = 'expired'; quote.timeline.push({ status: 'expired', at: new Date(), by: null }); await quote.save(); await emitQuote(quote, { activity: 'expired', actorRole: 'system' });
    fail(409, 'This quote has expired and can no longer be accepted.');
  }
}

async function sendQuote(id, user, input, revise = false) {
  const quote = await quoteForOperator(id, user._id);
  await ensureNotExpired(quote);
  if (revise ? !['quoted', 'revised'].includes(quote.status) : quote.status !== 'requested') fail(409, revise ? 'Only a live quote can be revised before rider acceptance.' : 'This request has already been answered.');
  const charge = Number(input.operatorCharge);
  if (!Number.isFinite(charge) || charge < 0 || charge > 1_000_000_000) fail(400, 'operatorCharge must be a non-negative amount.');
  let aircraftPositioningMinutes;
  if (input.aircraftPositioningMinutes !== undefined && input.aircraftPositioningMinutes !== '') {
    aircraftPositioningMinutes = Number(input.aircraftPositioningMinutes);
    if (!Number.isInteger(aircraftPositioningMinutes) || aircraftPositioningMinutes < 0 || aircraftPositioningMinutes > 1440) fail(400, 'Aircraft positioning time must be a whole number from 0 to 1440 minutes.');
  }
  const inclusions = validTextList(input.inclusions, 'inclusions');
  const exclusions = validTextList(input.exclusions, 'exclusions');
  const cancellationTerms = typeof input.cancellationTerms === 'string' ? input.cancellationTerms.trim() : defaultCancellationTerms;
  const paymentTerms = typeof input.paymentTerms === 'string' ? input.paymentTerms.trim() : defaultPaymentTerms;
  if (cancellationTerms.length > 3000 || paymentTerms.length > 3000) fail(400, 'Terms must be at most 3000 characters.');
  const allowedHours = await getSetting('quote.defaultValidityOptions', allowedValidityHours);
  const hours = Number(input.validityHours);
  if (!Array.isArray(allowedHours) || !allowedHours.includes(hours)) fail(400, 'validityHours is not one of the configured options.');
  const { calculation, fareRecord } = await fareForQuote(quote, charge);
  if (revise) {
    const reason = requireText(input.reason, 'Revision reason', 1000);
    quote.revisions.push({ at: new Date(), reason, oldTotal: quote.customerTotal, newTotal: calculation.customerTotal, approved: false, termsVersion: quote.termsVersion + 1 });
    quote.status = 'revised';
    quote.termsVersion += 1;
  } else {
    quote.status = 'quoted'; quote.termsVersion = 1;
  }
  quote.operatorCharge = charge;
  quote.aircraftPositioningMinutes = aircraftPositioningMinutes;
  quote.customerTotal = calculation.customerTotal;
  quote.operatorUpdatedAt = new Date();
  quote.customerAirFare = calculation.customerAirFare;
  quote.addOns = calculation.addOns;
  quote.taxes = calculation.taxes;
  quote.fareRecord = fareRecord._id;
  quote.inclusions = inclusions; quote.exclusions = exclusions;
  quote.validUntil = new Date(Date.now() + hours * 60 * 60 * 1000);
  const configuredCancellation = await getSetting('quote.defaultCancellationTerms', defaultCancellationTerms);
  quote.cancellationTerms = cancellationTerms || configuredCancellation;
  quote.paymentTerms = paymentTerms || defaultPaymentTerms;
  if (input.notes !== undefined) quote.notes = String(input.notes).trim().slice(0, 3000);
  quote.timeline.push({ status: quote.status, at: new Date(), by: user._id });
  await quote.save(); await emitQuote(quote, { activity: revise ? 'revised' : 'quoted', actorRole: 'operator' });
  return operatorView(quote);
}

async function declineByOperator(id, user, reason) {
  const quote = await quoteForOperator(id, user._id); await ensureNotExpired(quote);
  if (quote.status !== 'requested') fail(409, 'This request has already been answered.');
  quote.status = 'declined'; quote.declineReason = requireText(reason, 'Decline reason', 1000); quote.timeline.push({ status: 'declined', at: new Date(), by: user._id });
  await quote.save(); await emitQuote(quote, { activity: 'declined', actorRole: 'operator' }); return operatorView(quote);
}

function addOnsTotal(items = []) { return items.reduce((sum, item) => sum + (Number(item?.price) || 0), 0); }

async function createAcceptedBooking(quote, rider) {
  const mission = quote.mission;
  const fleet = await Fleet.findOneAndUpdate({ _id: quote.fleet, status: 'available' }, { $set: { status: 'on_mission' } }, { new: true });
  if (!fleet) fail(409, 'The quoted aircraft is no longer available. Ask the operator for an updated quote.');
  let booking;
  try {
    booking = await Booking.create({ rider: rider._id, missionType: quote.missionType, missionDetails: quote.missionDetails, needsOpsReview: quote.needsOpsReview, patient: mission.patient, mode: 'air', type: 'instant', hospital: mission.hospital || undefined, hospitalSnapshot: mission.hospital ? undefined : mission.hospitalSnapshot, fleetId: fleet._id, originalFleetId: fleet._id, tailNumber: fleet.tailNumber, journeyStages: mission.journeyStages, totalCost: quote.customerTotal, status: 'requested', overallStatus: 'searching' });
    const [firstAirport, lastAirport] = await Promise.all([
      Airport.findOne({ code: mission.airports.departure?.name?.match(/\(([A-Z]{3})\)/)?.[1] }).lean(),
      Airport.findOne({ code: mission.airports.arrival?.name?.match(/\(([A-Z]{3})\)/)?.[1] }).lean(),
    ]);
    const firstPoint = firstAirport ? { name: `${firstAirport.name} (${firstAirport.code})`, lat: firstAirport.lat, lng: firstAirport.lng } : mission.airports.departure;
    const lastPoint = lastAirport ? { name: `${lastAirport.name} (${lastAirport.code})`, lat: lastAirport.lat, lng: lastAirport.lng } : mission.airports.arrival;
    const stageRows = mission.journeyStages || [];
    const patientInfo = { name: mission.patient.name, age: mission.patient.age, condition: mission.patient.condition, emergencyLevel: mission.patient.emergencyLevel, attendants: mission.patient.attendants };
    const rows = [
      { legIndex: 1, type: 'ground', pickup: { name: 'Patient location', lat: mission.patient.lat, lng: mission.patient.lng }, drop: firstPoint, stage: stageRows[0] },
      { legIndex: 2, type: 'air', pickup: firstPoint, drop: lastPoint, stage: stageRows[1] },
      { legIndex: 3, type: 'ground', pickup: lastPoint, drop: { name: mission.hospitalSnapshot?.name || 'Hospital', lat: mission.hospitalSnapshot?.lat, lng: mission.hospitalSnapshot?.lng }, stage: stageRows[2] },
    ];
    const duties = await Duty.create(rows.map(({ legIndex, type, pickup, drop, stage }) => ({
      booking: booking._id, legIndex, type, pickup, drop, distanceKm: stage?.distance || 0,
      durationMin: stage?.time || 0, fare: type === 'air' ? quote.operatorCharge : stage?.cost || 0,
      patientInfo, status: 'pending', ...(type === 'air' ? { aircraft: fleet._id, ...(fleet.pilots?.[0] ? { pilot: fleet.pilots[0] } : fleet.pilotName ? { pilot: { name: fleet.pilotName, licenseNo: '' } } : {}) } : {}),
      timeline: [{ status: 'pending', at: new Date(), by: rider._id }],
    })));
    booking.duties = duties.map((duty) => duty._id); await booking.save();
    return booking;
  } catch (error) {
    if (booking) { await Duty.deleteMany({ booking: booking._id }); await Booking.deleteOne({ _id: booking._id }); }
    await Fleet.updateOne({ _id: fleet._id, status: 'on_mission' }, { $set: { status: 'available' } });
    throw error;
  }
}

async function acceptQuote(id, rider) {
  const quote = await quoteForRider(id, rider._id); await ensureNotExpired(quote);
  if (!['quoted', 'revised'].includes(quote.status)) fail(409, 'Only a current quote can be accepted.');
  if (quote.status === 'revised' && (!quote.revisions.length || quote.revisions[quote.revisions.length - 1].approved)) fail(409, 'There is no revised price awaiting approval.');
  const beforeStatus = quote.status;
  const booking = await createAcceptedBooking(quote, rider);
  const changed = await Quote.findOneAndUpdate({ _id: quote._id, rider: rider._id, status: beforeStatus, validUntil: { $gt: new Date() }, booking: null }, { $set: { status: 'accepted', booking: booking._id, bookingRef: booking.reference, acceptedAt: new Date(), ...(beforeStatus === 'revised' ? { 'revisions.$[revision].approved': true } : {}) }, $push: { timeline: { status: 'accepted', at: new Date(), by: rider._id } } }, { new: true, ...(beforeStatus === 'revised' ? { arrayFilters: [{ 'revision.termsVersion': quote.termsVersion, 'revision.approved': false }] } : {}) });
  if (!changed) {
    await Duty.deleteMany({ booking: booking._id }); await Booking.deleteOne({ _id: booking._id });
    await Fleet.updateOne({ _id: quote.fleet, status: 'on_mission' }, { $set: { status: 'available' } });
    fail(409, 'This quote was updated or accepted elsewhere. Refresh and try again.');
  }
  try { await require('./dispatchService').dispatchInitial(booking._id); }
  catch (error) { console.error('Accepted quote dispatch failed:', error.message); }
  try { await require('./referralService').createForBooking(booking._id, { quoteId: changed._id }); }
  catch (error) { console.error(`Referral creation failed for accepted quote ${quote._id}:`, error.message); }
  const competing = await Quote.find({ requestRef: quote.requestRef, rider: rider._id, _id: { $ne: quote._id }, status: { $in: ['requested', 'quoted', 'revised'] } });
  for (const other of competing) { other.status = 'withdrawn'; other.timeline.push({ status: 'withdrawn', at: new Date(), by: rider._id }); await other.save(); await emitQuote(other, { activity: 'withdrawn', actorRole: 'rider' }); }
  await emitQuote(changed, { activity: 'accepted', actorRole: 'rider' });
  return customerView(changed);
}

async function declineByRider(id, rider, reason) {
  const quote = await quoteForRider(id, rider._id); await ensureNotExpired(quote);
  if (!['requested', 'quoted', 'revised'].includes(quote.status)) fail(409, 'This quote can no longer be declined.');
  quote.status = 'declined'; quote.declineReason = typeof reason === 'string' ? reason.trim().slice(0, 1000) : ''; quote.timeline.push({ status: 'declined', at: new Date(), by: rider._id });
  await quote.save(); await emitQuote(quote, { activity: 'declined', actorRole: 'rider' }); return customerView(quote);
}

async function askQuestion(id, rider, body) {
  const quote = await quoteForRider(id, rider._id);
  if (!['requested', 'quoted', 'revised'].includes(quote.status)) fail(409, 'This quote is no longer active.');
  const note = requireText(body, 'Question', 1000);
  quote.messages.push({ at: new Date(), by: rider._id, body: note }); await quote.save(); await emitQuote(quote, { activity: 'question', actorRole: 'rider' }); return customerView(quote);
}

async function sweepExpiredQuotes(now = new Date()) {
  const expired = await Quote.find({ status: { $in: ['requested', 'quoted', 'revised'] }, validUntil: { $lte: now } });
  let count = 0;
  for (const quote of expired) {
    quote.status = 'expired'; quote.timeline.push({ status: 'expired', at: now, by: null }); await quote.save(); await emitQuote(quote, { activity: 'expired', actorRole: 'system' }); count += 1;
  }
  return count;
}

async function operatorRequests(userId) {
  const operator = await AirOperator.findOne({ users: userId }).select('_id').lean();
  if (!operator) fail(403, 'Operator profile not found.');
  const quotes = await Quote.find({ operator: operator._id, status: { $in: ['requested', 'quoted', 'revised'] } }).select('+operatorCharge').sort({ createdAt: -1 }).limit(100);
  return quotes.map((quote) => ({ ...operatorView(quote), isNew: !seenAtFor(quote, userId) }));
}

async function riderQuotes(userId) {
  const quotes = await Quote.find({ rider: userId }).sort({ createdAt: -1 }).limit(100);
  return quotes.map(customerView);
}

function seenAtFor(quote, userId) {
  return quote.seenBy?.find((entry) => sameId(entry.user, userId))?.seenAt || null;
}

async function markQuoteSeen(id, user) {
  if (!mongoose.isValidObjectId(id)) fail(400, 'Invalid quote id.');
  const filter = { _id: id };
  if (user.role === 'rider') filter.rider = user._id;
  else if (user.role === 'operator') {
    const operator = await AirOperator.findOne({ users: user._id }).select('_id').lean();
    if (!operator) fail(403, 'Operator profile not found.');
    filter.operator = operator._id;
  } else fail(403, 'This quote is not available to this account.');
  const quote = await Quote.findOne(filter);
  if (!quote) fail(404, 'Quote not found.');
  const seenAt = new Date();
  const seen = quote.seenBy.find((entry) => sameId(entry.user, user._id));
  if (seen) seen.seenAt = seenAt;
  else quote.seenBy.push({ user: user._id, seenAt });
  await quote.save();
  return { quoteId: String(quote._id), seenAt };
}

async function operatorQuoteSummary(userId) {
  const operator = await AirOperator.findOne({ users: userId }).select('_id').lean();
  if (!operator) fail(403, 'Operator profile not found.');
  const quotes = await Quote.find({ operator: operator._id, status: { $in: ['requested', 'revised', 'quoted'] } })
    .select('status seenBy messages rider').sort({ createdAt: -1 }).limit(500).lean();
  let newRequests = 0; let revisedRequests = 0; let unreadQuestions = 0;
  for (const quote of quotes) {
    const seenAt = seenAtFor(quote, userId);
    if (quote.status === 'requested' && !seenAt) newRequests += 1;
    if (quote.status === 'revised' && !seenAt) revisedRequests += 1;
    unreadQuestions += (quote.messages || []).filter((message) => sameId(message.by, quote.rider) && (!seenAt || new Date(message.at).getTime() > new Date(seenAt).getTime())).length;
  }
  return { newRequests, revisedRequests, unreadQuestions, total: newRequests + revisedRequests + unreadQuestions };
}

async function riderQuoteSummary(userId) {
  const quotes = await Quote.find({ rider: userId, status: { $in: ['quoted', 'revised'] } })
    .select('seenBy status operatorUpdatedAt').lean();
  const unreadQuotes = quotes.filter((quote) => {
    const seenAt = seenAtFor(quote, userId);
    return !seenAt || (quote.operatorUpdatedAt && new Date(quote.operatorUpdatedAt).getTime() > new Date(seenAt).getTime());
  }).length;
  return { unreadQuotes, total: unreadQuotes };
}

async function adminQuotes() {
  const quotes = await Quote.find().select('+operatorCharge').populate('rider', 'name phone').populate('operator', 'companyName').populate('fareRecord').sort({ createdAt: -1 }).limit(200);
  return quotes.map(adminView);
}

module.exports = { createQuoteRequests, quoteSettings, quoteForRider, quoteForOperator, sendQuote, declineByOperator, acceptQuote, declineByRider, askQuestion, sweepExpiredQuotes, operatorRequests, riderQuotes, markQuoteSeen, operatorQuoteSummary, riderQuoteSummary, customerView, operatorView, adminQuotes };
