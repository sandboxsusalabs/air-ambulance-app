const Airport = require('../models/Airport');
const Booking = require('../models/Booking');
const Driver = require('../models/Driver');
const Fleet = require('../models/Fleet');
const Quote = require('../models/Quote');
const { haversineKm } = require('../utils/geo');
const journeyPricing = require('../../shared/journeyPricing.json');
const dispatchConfig = require('../config/dispatch');
const { getPickupEtaConfig } = require('../config/pickupEta');
const { estimatePickupEta, customerView, selectNearestFreshDriver } = require('./pickupEtaEstimate');

function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function validCoords(lat, lng) { return Number.isFinite(Number(lat)) && Number(lat) >= 6.5 && Number(lat) <= 37.6 && Number.isFinite(Number(lng)) && Number(lng) >= 68 && Number(lng) <= 97.5; }
async function dataFor({ lat, lng, departureAirportId, departureAirportCode, aircraftId, quoteId, patientToAirportMinutes }) {
  if (!validCoords(lat, lng)) fail(400, 'Provide pickup coordinates within India.');
  let quote = null;
  if (quoteId) {
    quote = await Quote.findById(quoteId).select('fleet aircraftPositioningMinutes mission').lean();
    if (!quote) fail(404, 'Quote not found.');
    aircraftId = quote.fleet;
    departureAirportId = departureAirportId || quote.mission?.departureAirportId;
    lat = lat ?? quote.mission?.patient?.lat;
    lng = lng ?? quote.mission?.patient?.lng;
    patientToAirportMinutes = patientToAirportMinutes ?? quote.mission?.journeyStages?.[0]?.time;
  }
  let departureAirport = departureAirportId ? await Airport.findById(departureAirportId).lean() : null;
  if (!departureAirport && departureAirportCode) departureAirport = await Airport.findOne({ code: String(departureAirportCode).toUpperCase() }).lean();
  if (departureAirportId && !departureAirport) fail(400, 'Departure airport is invalid.');
  if (!departureAirport) {
    const airports = await Airport.find().lean();
    departureAirport = airports.map((airport) => ({ ...airport, _distance: haversineKm(Number(lat), Number(lng), airport.lat, airport.lng) })).sort((a, b) => a._distance - b._distance)[0] || null;
  }
  const aircraft = aircraftId ? await Fleet.findById(aircraftId).populate('baseAirport currentRoute.from currentRoute.to', 'name code city lat lng').lean() : null;
  if (aircraftId && !aircraft) fail(404, 'Selected aircraft was not found.');
  const now = new Date();
  const config = await getPickupEtaConfig();
  const cutoff = new Date(now.getTime() - Number(config.STALE_DRIVER_FIX_MINUTES) * 60000);
  const drivers = await Driver.find({ isOnline: true, isAvailable: true, currentDutyId: null, 'location.lat': { $exists: true }, 'location.lng': { $exists: true } }).populate('user', 'name phone').lean();
  const freshDrivers = drivers.filter((driver) => validCoords(driver.location?.lat, driver.location?.lng));
  const nearestDriver = selectNearestFreshDriver(freshDrivers, { lat, lng }, { now, staleMinutes: config.STALE_DRIVER_FIX_MINUTES, roadFactor: config.ROAD_FACTOR, speedKmph: config.GROUND_AVG_SPEED_KMPH, city: departureAirport?.city || '', candidateRadiusKm: dispatchConfig.candidateRadiusKm, expandedRadiusKm: dispatchConfig.expandedRadiusKm });
  let aircraftPositioningMinutes = quote?.aircraftPositioningMinutes;
  let aircraftPositioningSource = 'estimate';
  let aircraftPositioningMessage;
  if (aircraftPositioningMinutes !== undefined && aircraftPositioningMinutes !== null && aircraftPositioningMinutes !== '' && Number.isFinite(Number(aircraftPositioningMinutes))) aircraftPositioningSource = 'operator estimate';
  else if (aircraft?.status === 'available' && String(aircraft.baseAirport?._id || aircraft.baseAirport) === String(departureAirport?._id)) aircraftPositioningMinutes = 0;
  else if (aircraft?.status === 'returning' && Number.isFinite(Number(aircraft.eta))) aircraftPositioningMinutes = Math.max(0, Number(aircraft.eta));
  else { aircraftPositioningMinutes = 'unknown'; aircraftPositioningMessage = aircraft ? 'Aircraft readiness is not available' : 'Select an aircraft to estimate positioning'; }
  const patientLegTime = Number(patientToAirportMinutes);
  const result = estimatePickupEta({
    config,
    computedAt: now,
    aircraftPositioningMinutes,
    aircraftPositioningSource,
    aircraftPositioningMessage,
    groundAccessMinutes: nearestDriver?.minutes ?? 'unknown',
    groundAccessSource: 'last known driver position',
    groundAccessMessage: nearestDriver ? undefined : 'An ambulance will be arranged by our team',
    patientToAirportMinutes: Number.isFinite(patientLegTime) && patientLegTime >= 0 ? patientLegTime : 'unknown',
    handoverMinutes: Number(journeyPricing.handoverMinutes) || 0,
    departureAirport,
    aircraft,
  });
  return {
    public: customerView(result),
    internal: {
      pickup: { lat: Number(lat), lng: Number(lng) },
      departureAirport: departureAirport ? { id: departureAirport._id, name: departureAirport.name, code: departureAirport.code } : null,
      aircraft: aircraft ? { id: aircraft._id, tailNumber: aircraft.tailNumber, status: aircraft.status, baseAirport: aircraft.baseAirport?._id || aircraft.baseAirport, eta: aircraft.eta, currentRoute: aircraft.currentRoute } : null,
      selectedDriver: nearestDriver ? { id: nearestDriver.driver._id, userId: nearestDriver.driver.user?._id, name: nearestDriver.driver.user?.name, phone: nearestDriver.driver.user?.phone, location: nearestDriver.driver.location, straightLineKm: nearestDriver.straightLineKm, roadDistanceKm: nearestDriver.roadKm, accessMinutes: nearestDriver.minutes } : null,
      ignoredStaleDriverFixes: await Driver.countDocuments({ isOnline: true, isAvailable: true, 'location.updatedAt': { $lt: cutoff } }),
      patientToAirportMinutes: Number.isFinite(patientLegTime) ? patientLegTime : null,
      handoverMinutes: Number(journeyPricing.handoverMinutes) || 0,
      config,
      quote: quote ? { id: quote._id, aircraftPositioningMinutes: quote.aircraftPositioningMinutes } : null,
    },
  };
}

async function estimatePublic(body = {}) { return (await dataFor(body)).public; }
async function estimateAdmin(bookingId) {
  const booking = await Booking.findById(bookingId).populate('fleetId', 'tailNumber status baseAirport eta currentRoute').lean();
  if (!booking) fail(404, 'Booking not found.');
  const quote = await Quote.findOne({ booking: booking._id }).select('_id').lean();
  const airDuty = await require('../models/Duty').findOne({ booking: booking._id, legIndex: 2 }).select('pickup').lean();
  const airportCode = airDuty?.pickup?.name?.match(/\(([A-Z]{3})\)/)?.[1];
  const leg1 = Array.isArray(booking.journeyStages) ? booking.journeyStages[0] : null;
  const data = await dataFor({ lat: booking.patient?.lat, lng: booking.patient?.lng, departureAirportCode: airportCode, aircraftId: booking.fleetId?._id, patientToAirportMinutes: leg1?.time, quoteId: quote?._id });
  return { ...data.public, internal: { ...data.internal, bookingId: booking._id, bookingReference: booking.reference, leg1Estimate: leg1 || null, missionType: booking.missionType || null } };
}

module.exports = { estimatePublic, estimateAdmin };
