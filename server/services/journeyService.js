const Airport = require('../models/Airport');
const Hospital = require('../models/Hospital');
const Aircraft = require('../models/Aircraft');
const Fleet = require('../models/Fleet');
const { haversineKm, round } = require('../utils/geo');
const pricing = require('../../shared/journeyPricing.json');

async function closestAirport(lat, lng, airportId, excludeId) {
  const airports = await Airport.find().lean();
  if (!airports.length) {
    const error = new Error('No airports are available. Run the seed script first.');
    error.status = 503;
    throw error;
  }
  const available = airports.filter((airport) => !excludeId || String(airport._id) !== String(excludeId));
  if (airportId) {
    const requested = available.find((airport) => String(airport._id) === String(airportId));
    if (!requested) {
      const error = new Error('The selected departure and arrival airports must be different valid airports.');
      error.status = 400;
      throw error;
    }
    return { ...requested, distance: haversineKm(lat, lng, requested.lat, requested.lng) };
  }
  return available.map((airport) => ({ ...airport, distance: haversineKm(lat, lng, airport.lat, airport.lng) }))
    .sort((a, b) => a.distance - b.distance)[0];
}

async function calculateJourney({ lat, lng, hospitalId, aircraftId, departureAirportId, arrivalAirportId }) {
  const [hospital, aircraft] = await Promise.all([
    Hospital.findById(hospitalId).lean(),
    Fleet.findById(aircraftId).lean().then((item) => item || Aircraft.findById(aircraftId).lean()),
  ]);
  if (!hospital) {
    const error = new Error('Hospital not found.'); error.status = 404; throw error;
  }
  if (!aircraft) {
    const error = new Error('Aircraft not found.'); error.status = 404; throw error;
  }
  return calculateJourneyToCoordinates({ lat, lng, destination: hospital, aircraft, hospitalId, departureAirportId, arrivalAirportId });
}

async function calculateJourneyToCoordinates({ lat, lng, destination, aircraftId, aircraft: providedAircraft, hospitalId, departureAirportId, arrivalAirportId }) {
  const [hospital, aircraft] = await Promise.all([
    destination ? Promise.resolve(destination) : Hospital.findById(hospitalId).lean(),
    providedAircraft ? Promise.resolve(providedAircraft) : Fleet.findById(aircraftId).lean().then((item) => item || Aircraft.findById(aircraftId).lean()),
  ]);
  if (!hospital) {
    const error = new Error('Hospital not found.'); error.status = 404; throw error;
  }
  if (!aircraft) {
    const error = new Error('Aircraft not found.'); error.status = 404; throw error;
  }
  if (aircraft.status && aircraft.status !== 'available') {
    const error = new Error('This aircraft is no longer available. Please select another aircraft.'); error.status = 409; throw error;
  }
  const pickupAirport = await closestAirport(lat, lng, departureAirportId);
  if (aircraft.baseAirport && String(aircraft.baseAirport) !== String(pickupAirport._id)) {
    const error = new Error('The selected aircraft is based at a different departure airport. Select aircraft available at the pickup airport.');
    error.status = 409;
    throw error;
  }
  const hospitalAirport = await closestAirport(hospital.lat, hospital.lng, arrivalAirportId, pickupAirport._id);
  const groundPickupKm = pickupAirport.distance;
  const airKm = haversineKm(pickupAirport.lat, pickupAirport.lng, hospitalAirport.lat, hospitalAirport.lng);
  const groundHospitalKm = hospitalAirport.distance;
  if (!Number.isFinite(airKm) || airKm < 1) {
    const error = new Error('A non-zero flight between different airports is required for an air ambulance journey.');
    error.status = 422;
    throw error;
  }
  const groundOneCost = Math.round(groundPickupKm * pricing.groundRatePerKm) + pricing.groundBaseFee;
  const speed = aircraft.cruiseSpeed || aircraft.speed;
  const flightCost = Math.round(airKm * aircraft.pricePerKm) + pricing.airBaseFee;
  const groundTwoCost = Math.round(groundHospitalKm * pricing.groundRatePerKm) + pricing.groundBaseFee;
  const subtotal = groundOneCost + flightCost + groundTwoCost;
  const taxes = Math.round(subtotal * pricing.taxPercent / 100);
  const stages = [
    { type: 'ground-pickup', origin: 'Patient location', destination: `${pickupAirport.name} (${pickupAirport.code})`, distance: round(groundPickupKm), time: round(groundPickupKm / pricing.groundSpeedKmph * 60), cost: groundOneCost },
    { type: 'air-transfer', origin: `${pickupAirport.name} (${pickupAirport.code})`, destination: `${hospitalAirport.name} (${hospitalAirport.code})`, distance: round(airKm), time: round(airKm / speed * 60 + pricing.takeoffLandingMinutes), cost: flightCost },
    { type: 'ground-hospital', origin: `${hospitalAirport.name} (${hospitalAirport.code})`, destination: hospital.name, distance: round(groundHospitalKm), time: round(groundHospitalKm / pricing.groundSpeedKmph * 60), cost: groundTwoCost },
  ];
  return {
    hospital,
    aircraft,
    hospitalId,
    airports: { pickup: pickupAirport, hospital: hospitalAirport },
    stages,
    totals: {
      distance: round(stages.reduce((total, stage) => total + stage.distance, 0)),
      time: round(stages.reduce((total, stage) => total + stage.time, 0) + pricing.handoverMinutes * 2),
      cost: subtotal + taxes,
    },
    handoverMinutes: pricing.handoverMinutes,
    costBreakdown: { groundOne: groundOneCost, flight: flightCost, groundTwo: groundTwoCost, taxes, total: subtotal + taxes },
    estimateNote: 'Sample estimate. All distances, times and rates are indicative; final costs require operator confirmation.',
  };
}

module.exports = { calculateJourney, calculateJourneyToCoordinates };
