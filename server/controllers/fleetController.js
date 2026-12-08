const mongoose = require('mongoose');
const Airport = require('../models/Airport');
const Fleet = require('../models/Fleet');
const { haversineKm, round } = require('../utils/geo');

const summaryFor = (fleet) => ({
  total: fleet.length,
  available: fleet.filter((item) => item.status === 'available').length,
  onMission: fleet.filter((item) => item.status === 'on_mission').length,
  returning: fleet.filter((item) => item.status === 'returning').length,
  maintenance: fleet.filter((item) => item.status === 'maintenance').length,
});

exports.airportFleet = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid airport id.' });
  const airport = await Airport.findById(req.params.id).lean();
  if (!airport) return res.status(404).json({ message: 'Airport not found.' });
  const fleet = await Fleet.find({ baseAirport: airport._id }).populate('currentRoute.from currentRoute.to', 'name code city lat lng').populate('operator', 'companyName').sort({ tailNumber: 1 }).lean();
  res.json({ airport, summary: summaryFor(fleet), aircraft: fleet, demo: true });
};

exports.overview = async (_req, res) => {
  const [airports, fleet] = await Promise.all([Airport.find().sort({ city: 1 }).lean(), Fleet.find().lean()]);
  res.json({ airports: airports.map((airport) => ({ ...airport, summary: summaryFor(fleet.filter((item) => String(item.baseAirport) === String(airport._id))) })), demo: true });
};

exports.getFleetAircraft = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid aircraft id.' });
  const aircraft = await Fleet.findById(req.params.id).populate('baseAirport currentRoute.from currentRoute.to').lean();
  if (!aircraft) return res.status(404).json({ message: 'Aircraft not found.' });
  res.json({ aircraft, demo: true });
};

exports.nearestAvailable = async (airportId) => {
  const origin = await Airport.findById(airportId).lean();
  if (!origin) return null;
  const airports = await Airport.find().lean();
  const rows = await Fleet.aggregate([{ $match: { status: 'available' } }, { $group: { _id: '$baseAirport', available: { $sum: 1 } } }]);
  const counts = new Map(rows.map((row) => [String(row._id), row.available]));
  return airports.filter((airport) => counts.get(String(airport._id)) > 0)
    .map((airport) => ({ ...airport, available: counts.get(String(airport._id)), distanceKm: round(haversineKm(origin.lat, origin.lng, airport.lat, airport.lng)) }))
    .sort((a, b) => a.distanceKm - b.distanceKm)[0] || null;
};

exports.summaryFor = summaryFor;
