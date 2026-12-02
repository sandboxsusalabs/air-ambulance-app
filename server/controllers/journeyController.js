const mongoose = require('mongoose');
const { calculateJourney } = require('../services/journeyService');

exports.calculate = async (req, res) => {
  const { lat, lng, hospitalId, aircraftId, fleetId, departureAirportId, arrivalAirportId } = req.body || {};
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90
    || typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return res.status(400).json({ message: 'lat and lng must be numbers within valid coordinate ranges.' });
  }
  if (!mongoose.isValidObjectId(hospitalId) || !mongoose.isValidObjectId(fleetId || aircraftId)) {
    return res.status(400).json({ message: 'Valid hospitalId and fleetId (or aircraftId) are required.' });
  }
  const journey = await calculateJourney({ lat, lng, hospitalId, aircraftId: fleetId || aircraftId, departureAirportId, arrivalAirportId });
  res.json(journey);
};
