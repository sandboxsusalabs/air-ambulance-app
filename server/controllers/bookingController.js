const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const { calculateJourney, calculateJourneyToCoordinates } = require('../services/journeyService');
const pricing = require('../../shared/journeyPricing.json');
const Fleet = require('../models/Fleet');

exports.createBooking = async (req, res) => {
  const body = req.body || {};
  const patient = body.patient;
  if (!patient || typeof patient !== 'object') return res.status(400).json({ message: 'patient details are required.' });
  const { name, age, gender, phone, condition, lat, lng } = patient;
  const attendants = patient.attendants === undefined ? 1 : Number(patient.attendants);
  const pickupTime = patient.pickupTime;
  const emergencyLevel = patient.emergencyLevel;
  const mode = body.mode || 'air';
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
    const Hospital = require('../models/Hospital');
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
    patient: { name: name.trim(), age: age === undefined || age === '' ? undefined : Number(age), gender: typeof gender === 'string' ? gender.trim().slice(0, 40) : '', phone: phone.trim(), condition: condition.trim(), attendants, pickupTime, emergencyLevel, lat, lng },
    mode,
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
    tailNumber: fleetAircraft?.tailNumber,
    journeyStages,
    totalCost,
  });
  if (fleetAircraft) {
    const updated = await Fleet.findOneAndUpdate({ _id: fleetAircraft._id, status: 'available' }, { $set: { status: 'on_mission' } }, { new: true });
    if (!updated) {
      await Booking.findByIdAndDelete(booking._id);
      return res.status(409).json({ message: 'This aircraft was just booked. Please select another available aircraft.' });
    }
  }
  const saved = await Booking.findById(booking._id).populate('hospital').populate('aircraft').populate('fleetId');
  res.status(201).json({ message: 'Booking created.', booking: saved });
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
    const statuses = ['requested', 'confirmed', 'dispatched', 'in-flight', 'arrived', 'in-transit', 'completed', 'cancelled'];
    if (!statuses.includes(req.query.status)) return res.status(400).json({ message: `status must be one of: ${statuses.join(', ')}.` });
    filter.status = req.query.status;
  }
  const [bookings, total] = await Promise.all([
    Booking.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('hospital', 'name city').populate('aircraft', 'name type'),
    Booking.countDocuments(filter),
  ]);
  res.json({ bookings, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};
