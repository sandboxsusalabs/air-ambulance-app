const Airport = require('../models/Airport');
const { haversineKm, round } = require('../utils/geo');

exports.listAirports = async (req, res) => {
  const airports = await Airport.find().sort({ city: 1, name: 1 }).lean();
  res.json({ count: airports.length, airports });
};

exports.nearestAirport = async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (req.query.lat === undefined || req.query.lng === undefined || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return res.status(400).json({ message: 'Provide valid lat (-90 to 90) and lng (-180 to 180) query parameters.' });
  }
  const airports = await Airport.find().lean();
  const sorted = airports.map((airport) => ({ ...airport, distanceKm: round(haversineKm(lat, lng, airport.lat, airport.lng)) }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
  if (!sorted.length) return res.status(404).json({ message: 'No airports found. Run the seed script first.' });
  res.json({ airport: sorted[0] });
};
