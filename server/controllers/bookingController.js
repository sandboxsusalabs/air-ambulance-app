const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const { calculateJourney, calculateJourneyToCoordinates } = require('../services/journeyService');
const pricing = require('../../shared/journeyPricing.json');
const Fleet = require('../models/Fleet');
const Duty = require('../models/Duty');
const Airport = require('../models/Airport');
const Driver = require('../models/Driver');
const AirOperator = require('../models/AirOperator');
const scheduling = require('../config/scheduling');

function validateScheduledFor(value) {
  const timestamp = new Date(value).getTime();
  const delta = timestamp - Date.now();
  return Number.isFinite(timestamp) && delta >= 2 * 60 * 60 * 1000 && delta <= 30 * 24 * 60 * 60 * 1000 ? new Date(timestamp) : null;
}

exports.createBooking = async (req, res) => {
  const body = req.body || {};
  const consentService = require('../services/consentService');
  const consentExempt = req.user?.role === 'admin' || req.user?.demoBot === true;
  if (!consentExempt) { const consentCheck = await consentService.validatePayload(body.consent, req.user?._id); if (consentCheck.error) return res.status(400).json({ message: consentCheck.error }); }
  const patient = body.patient;
  if (!patient || typeof patient !== 'object') return res.status(400).json({ message: 'patient details are required.' });
  const { name, age, gender, phone, condition, lat, lng } = patient;
  const attendants = patient.attendants === undefined ? 1 : Number(patient.attendants);
  const pickupTime = patient.pickupTime;
  const emergencyLevel = patient.emergencyLevel;
  const mode = body.mode || 'air';
  let missionFields;
  try { missionFields = await require('../config/missionTypes').validateMission(body.missionType, body.missionDetails, { allowMissing: req.user?.role === 'admin' || req.user?.demoBot === true }); }
  catch (error) { return res.status(error.status || 400).json({ message: error.message }); }
  if (body.type !== undefined && !['instant', 'scheduled'].includes(body.type)) return res.status(400).json({ message: 'type must be instant or scheduled.' });
  const type = body.type === 'scheduled' ? 'scheduled' : 'instant';
  const scheduledFor = type === 'scheduled' ? validateScheduledFor(body.scheduledFor) : undefined;
  if (type === 'scheduled' && !scheduledFor) return res.status(400).json({ message: 'Choose a pickup time at least 2 hours and no more than 30 days from now.' });
  if (typeof name !== 'string' || !name.trim() || name.length > 120
    || typeof phone !== 'string' || !/^[+\d][\d\s()-]{6,18}$/.test(phone.trim())
    || typeof condition !== 'string' || !condition.trim() || condition.length > 500
    || typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90
    || typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180
    || !Number.isInteger(attendants) || attendants < 1 || attendants > 8
    || !pickupTime || !Number.isFinite(new Date(pickupTime).getTime())
    || !['critical', 'urgent', 'stable'].includes(emergencyLevel)
    || (age !== undefined && age !== '' && (!Number.isInteger(Number(age)) || Number(age) < 0 || Number(age) > 120))) {
    return res.status(400).json({ message: 'Provide a valid patient name, phone, condition, location, and 1 to 8 attendants.' });
  }
  if (mode !== 'air' && mode !== 'ground') return res.status(400).json({ message: 'mode must be air or ground.' });
  const hasHospitalId = mongoose.isValidObjectId(body.hospitalId);
  const hospitalSnapshot = body.hospitalSnapshot;
  if (!hasHospitalId && (!hospitalSnapshot || typeof hospitalSnapshot.name !== 'string' || !hospitalSnapshot.name.trim()
    || typeof hospitalSnapshot.lat !== 'number' || !Number.isFinite(hospitalSnapshot.lat) || hospitalSnapshot.lat < -90 || hospitalSnapshot.lat > 90
    || typeof hospitalSnapshot.lng !== 'number' || !Number.isFinite(hospitalSnapshot.lng) || hospitalSnapshot.lng < -180 || hospitalSnapshot.lng > 180)) {
    return res.status(400).json({ message: 'A valid hospitalId or hospitalSnapshot is required.' });
  }
  let hospital;
  let aircraft;
  let journeyStages;
  let totalCost;
  let fleetAircraft;
  if (mode === 'air') {
    if (!mongoose.isValidObjectId(body.aircraftId)) return res.status(400).json({ message: 'A valid aircraftId is required for air ambulance mode.' });
    const journey = hasHospitalId
      ? await calculateJourney({ lat, lng, hospitalId: body.hospitalId, aircraftId: body.fleetId || body.aircraftId, departureAirportId: body.departureAirportId, arrivalAirportId: body.arrivalAirportId })
      : await calculateJourneyToCoordinates({ lat, lng, destination: { ...hospitalSnapshot, _id: undefined }, aircraftId: body.fleetId || body.aircraftId, departureAirportId: body.departureAirportId, arrivalAirportId: body.arrivalAirportId });
    hospital = journey.hospital;
    aircraft = journey.aircraft;
    journeyStages = journey.stages;
    totalCost = journey.totals.cost;
    if (journey.aircraft.tailNumber) fleetAircraft = journey.aircraft;
  } else {
    if (!Number.isFinite(Number(body.distanceKm)) || Number(body.distanceKm) < 0
      || !Number.isFinite(Number(body.durationMinutes)) || Number(body.durationMinutes) < 0) {
      return res.status(400).json({ message: 'Ground ambulance mode requires valid distanceKm and durationMinutes.' });
    }
    if (hasHospitalId) {
      const Hospital = require('../models/Hospital');
      hospital = await Hospital.findById(body.hospitalId);
      if (!hospital) return res.status(404).json({ message: 'Hospital not found.' });
    } else {
      hospital = { ...hospitalSnapshot, _id: null };
    }
    const distance = Number(body.distanceKm);
    const subtotal = Math.round(distance * pricing.groundRatePerKm) + pricing.groundBaseFee;
    totalCost = subtotal + Math.round(subtotal * pricing.taxPercent / 100);
    journeyStages = [{ type: 'ground-transfer', origin: 'Patient location', destination: hospital.name, distance, time: Number(body.durationMinutes), cost: totalCost }];
  }
  const booking = await Booking.create({
    rider: req.user?._id,
    ...missionFields,
    patient: { name: name.trim(), age: age === undefined || age === '' ? undefined : Number(age), gender: typeof gender === 'string' ? gender.trim().slice(0, 40) : '', phone: phone.trim(), condition: condition.trim(), attendants, pickupTime, emergencyLevel, lat, lng },
    mode,
    type,
    scheduledFor,
    ...(type === 'scheduled' ? { overallStatus: 'scheduled', status: 'scheduled' } : {}),
    hospital: hasHospitalId ? hospital._id : undefined,
    hospitalSnapshot: hasHospitalId ? undefined : {
      name: hospital.name,
      type: hospital.type === 'general' ? 'general' : 'specialised',
      speciality: hospital.speciality || '',
      lat: hospital.lat,
      lng: hospital.lng,
      phone: hospital.phone || '',
    },
    aircraft: fleetAircraft ? undefined : aircraft?._id,
    fleetId: fleetAircraft?._id,
    originalFleetId: fleetAircraft?._id,
    tailNumber: fleetAircraft?.tailNumber,
    journeyStages,
    totalCost,
  });
  if (!consentExempt) {
    try { await consentService.recordConsent(body.consent, { booking: booking._id, bookingRef: booking.reference }, req.user); }
    catch (error) { console.error('Consent record write failed; rolling back booking:', error.message); await Booking.deleteOne({ _id: booking._id }); return res.status(error.status || 503).json({ message: error.status === 400 ? error.message : 'Consent could not be securely recorded, so the booking was not created. Please try again.' }); }
  }
  if (fleetAircraft && type === 'instant') {
    const updated = await Fleet.findOneAndUpdate({ _id: fleetAircraft._id, status: 'available' }, { $set: { status: 'on_mission' } }, { new: true });
    if (!updated) {
      await Booking.findByIdAndDelete(booking._id);
      return res.status(409).json({ message: 'This aircraft was just booked. Please select another available aircraft.' });
    }
  }
  const patientInfo = { name: name.trim(), age: age === undefined || age === '' ? undefined : Number(age), condition: condition.trim(), emergencyLevel, attendants };
  const airportPoint = async (stageName) => {
    const code = stageName.match(/\(([A-Z]{3})\)/)?.[1];
    const airport = code ? await Airport.findOne({ code }).lean() : null;
    return airport ? { name: `${airport.name} (${airport.code})`, lat: airport.lat, lng: airport.lng } : { name: stageName, lat: hospital.lat, lng: hospital.lng };
  };
  let dutyRows;
  if (mode === 'air') {
    const firstAirport = await airportPoint(journeyStages[0].destination);
    const lastAirport = await airportPoint(journeyStages[2].origin);
    dutyRows = [
      { legIndex: 1, type: 'ground', pickup: { name: 'Patient location', lat, lng }, drop: firstAirport, stage: journeyStages[0] },
      { legIndex: 2, type: 'air', pickup: firstAirport, drop: lastAirport, stage: journeyStages[1] },
      { legIndex: 3, type: 'ground', pickup: lastAirport, drop: { name: hospital.name, lat: hospital.lat, lng: hospital.lng }, stage: journeyStages[2] },
    ];
  } else {
    dutyRows = [{ legIndex: 1, type: 'ground', pickup: { name: 'Patient location', lat, lng }, drop: { name: hospital.name, lat: hospital.lat, lng: hospital.lng }, stage: journeyStages[0] }];
  }
  let createdDuties = [];
  try {
    createdDuties = await Duty.create(dutyRows.map(({ legIndex, type, pickup, drop, stage }) => ({
      booking: booking._id, legIndex, type, pickup, drop, distanceKm: stage.distance, durationMin: stage.time, fare: stage.cost,
      patientInfo, status: 'pending',
      ...(type === 'air' && fleetAircraft ? { aircraft: fleetAircraft._id, ...(fleetAircraft.pilots?.[0] ? { pilot: fleetAircraft.pilots[0] } : fleetAircraft.pilotName ? { pilot: { name: fleetAircraft.pilotName, licenseNo: '' } } : {}) } : {}),
      timeline: [{ status: 'pending', at: new Date(), by: req.user._id }],
    })));
    booking.duties = createdDuties.map((duty) => duty._id);
    booking.overallStatus = type === 'scheduled' ? 'scheduled' : 'searching';
    await booking.save();
  } catch (error) {
    await Duty.deleteMany({ booking: booking._id });
    await Booking.findByIdAndDelete(booking._id);
    if (fleetAircraft && type === 'instant') await Fleet.updateOne({ _id: fleetAircraft._id, status: 'on_mission' }, { $set: { status: 'available' } });
    throw error;
  }
  if (type === 'instant') {
    try {
      await require('../services/dispatchService').dispatchInitial(booking._id);
    } catch (error) {
      console.error('Initial dispatch failed:', error.message);
    }
  }
  try { await require('../services/referralService').createForBooking(booking._id); }
  catch (error) { console.error(`Referral creation failed for booking ${booking._id}:`, error.message); }
  const saved = await Booking.findById(booking._id).populate('hospital').populate('aircraft').populate('fleetId');
  const notificationEventKey = type === 'scheduled' ? 'booking_scheduled' : 'booking_created';
  const realtime = require('../services/realtimeService');
  const createdPayload = { booking: saved, notificationEventKey };
  realtime.emitToUser(saved.rider, 'booking:updated', createdPayload);
  realtime.emitToAdmins('booking:updated', createdPayload);
  res.status(201).json({ message: 'Booking created.', booking: saved, dispatchLeadMinutes: scheduling.dispatchLeadMinutes, scheduleToolsEnabled: scheduling.demoScheduleToolsEnabled });
};

exports.updateSchedule = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid booking id.' });
  const scheduledFor = validateScheduledFor(req.body?.scheduledFor);
  if (!scheduledFor) return res.status(400).json({ message: 'Choose a pickup time at least 2 hours and no more than 30 days from now.' });
  const booking = await Booking.findOneAndUpdate({ _id: req.params.id, rider: req.user._id, type: 'scheduled', overallStatus: 'scheduled', scheduleDispatchLockUntil: { $exists: false } }, { $set: { scheduledFor, 'patient.pickupTime': scheduledFor } }, { new: true });
  if (!booking) return res.status(409).json({ message: 'Dispatch has started, so the pickup time can no longer be edited.' });
  res.json({ booking, dispatchLeadMinutes: scheduling.dispatchLeadMinutes, scheduleToolsEnabled: scheduling.demoScheduleToolsEnabled });
};

exports.dispatchScheduledNow = async (req, res) => {
  if (!scheduling.demoScheduleToolsEnabled) return res.status(404).json({ message: 'Dispatch now is available only in demo mode.' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid booking id.' });
  const booking = await Booking.findOne({ _id: req.params.id, rider: req.user._id, type: 'scheduled', overallStatus: 'scheduled' }).select('_id').lean();
  if (!booking) return res.status(409).json({ message: 'This scheduled booking is no longer waiting for dispatch.' });
  await require('../services/scheduleService').startScheduledBooking(booking._id, { force: true });
  res.json({ message: 'Finding your ambulance now.' });
};

exports.getBooking = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid booking id.' });
  const booking = await Booking.findById(req.params.id).populate('hospital').populate('aircraft').populate('fleetId');
  if (!booking) return res.status(404).json({ message: 'Booking not found.' });
  res.json({ booking });
};

exports.listBookings = async (req, res) => {
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(400).json({ message: 'page must be positive and limit must be between 1 and 100.' });
  }
  const filter = {};
  if (req.query.status !== undefined) {
    const statuses = ['scheduled', 'requested', 'confirmed', 'dispatched', 'in-flight', 'arrived', 'in-transit', 'completed', 'cancelled'];
    if (!statuses.includes(req.query.status)) return res.status(400).json({ message: `status must be one of: ${statuses.join(', ')}.` });
    filter.status = req.query.status;
  }
  const [bookings, total] = await Promise.all([
    Booking.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('hospital', 'name city').populate('aircraft', 'name type'),
    Booking.countDocuments(filter),
  ]);
  res.json({ bookings, pagination: { page, limit, total, pages: Math.ceil(total / limit) }, dispatchLeadMinutes: scheduling.dispatchLeadMinutes });
};

exports.listMyBookings = async (req, res) => {
  const bookings = await Booking.find({ rider: req.user._id }).select('reference overallStatus status type scheduledFor mode totalCost createdAt hospital hospitalSnapshot patient.name').sort({ createdAt: -1 }).limit(100).populate('hospital', 'name city').lean();
  res.json({ bookings, dispatchLeadMinutes: scheduling.dispatchLeadMinutes, scheduleToolsEnabled: scheduling.demoScheduleToolsEnabled });
};

exports.getTrackingBooking = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid booking id.' });
  const booking = await Booking.findOne({ _id: req.params.id, rider: req.user._id }).populate('hospital', 'name city phone').populate('fleetId', 'tailNumber model aircraftType').lean();
  if (!booking) return res.status(404).json({ message: 'Booking not found.' });
  const duties = await Duty.find({ booking: booking._id }).sort({ legIndex: 1 }).lean();
  const enrichedDuties = await Promise.all(duties.map(async (duty) => {
    if (duty.assignedTo?.kind === 'driver') {
      const driver = await Driver.findById(duty.assignedTo.ref).select('user vehicleType vehicleNumber rating location city').populate('user', 'name phone').lean();
      return { ...duty, driver: driver ? { name: driver.user?.name || 'Assigned driver', phone: driver.user?.phone || '', vehicleType: driver.vehicleType, vehicleNumber: driver.vehicleNumber, rating: driver.rating, location: driver.location, city: driver.city } : null };
    }
    if (duty.type === 'air' && duty.assignedTo?.kind === 'operator') {
      const [operator, aircraft] = await Promise.all([
        AirOperator.findById(duty.assignedTo.ref).select('companyName contactPhone').lean(),
        duty.aircraft ? Fleet.findById(duty.aircraft).select('tailNumber model aircraftType').lean() : null,
      ]);
      return { ...duty, operator, aircraft };
    }
    if (duty.type === 'air' && duty.aircraft) return { ...duty, aircraft: await Fleet.findById(duty.aircraft).select('tailNumber model aircraftType').lean() };
    return duty;
  }));
  res.json({ booking, duties: enrichedDuties, dispatchLeadMinutes: scheduling.dispatchLeadMinutes, scheduleToolsEnabled: scheduling.demoScheduleToolsEnabled });
};

exports.submitRating = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid booking id.' });
  const stars = req.body?.stars === undefined || req.body?.stars === null || req.body?.stars === '' ? undefined : Number(req.body.stars);
  const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';
  if ((stars !== undefined && (!Number.isInteger(stars) || stars < 1 || stars > 5)) || comment.length > 1000 || (stars === undefined && !comment)) {
    return res.status(400).json({ message: 'Choose 1 to 5 stars or add a comment (up to 1000 characters).' });
  }
  const booking = await Booking.findOne({ _id: req.params.id, rider: req.user._id });
  if (!booking) return res.status(404).json({ message: 'Booking not found.' });
  if (booking.overallStatus !== 'completed') return res.status(409).json({ message: 'You can rate a journey after all duties are complete.' });
  booking.rating = { stars, comment, submittedAt: new Date() };
  await booking.save();
  res.json({ rating: booking.rating });
};
