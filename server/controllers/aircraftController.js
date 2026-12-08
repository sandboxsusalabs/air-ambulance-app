const Aircraft = require('../models/Aircraft');
const Fleet = require('../models/Fleet');

exports.listAircraft = async (req, res) => {
  let distance;
  if (req.query.distance !== undefined) {
    distance = Number(req.query.distance);
    if (!Number.isFinite(distance) || distance < 0 || distance > 50000) return res.status(400).json({ message: 'distance must be a number between 0 and 50000 km.' });
  }
  const aircraft = req.query.airportId
    ? await Fleet.find({ baseAirport: req.query.airportId, status: 'available' }).populate('operator', 'companyName').lean().then((items) => items.map((item) => ({ ...item, name: item.tailNumber, type: item.aircraftType, speed: item.cruiseSpeed, staff: [item.staff?.doctors ? `${item.staff.doctors} doctor(s)` : null, item.staff?.paramedics ? `${item.staff.paramedics} paramedic(s)` : null, item.staff?.nurses ? `${item.staff.nurses} nurse(s)` : null].filter(Boolean) })))
    : await Aircraft.find().lean();
  const results = aircraft.map((item) => ({ ...item, ...(distance === undefined ? {} : { estimatedAirCost: Math.ceil(distance * item.pricePerKm) }) }))
    .sort((a, b) => distance === undefined ? a.pricePerKm - b.pricePerKm : a.estimatedAirCost - b.estimatedAirCost);
  res.json({ count: results.length, aircraft: results, ...(distance === undefined ? {} : { distanceKm: distance }) });
};
