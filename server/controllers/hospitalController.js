const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const Airport = require('../models/Airport');
const { haversineKm, round } = require('../utils/geo');
const pricing = require('../../shared/journeyPricing.json');

function queryCoordinate(value, name, min, max) {
  if (value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    const error = new Error(`${name} must be a number between ${min} and ${max}.`); error.status = 400; throw error;
  }
  return number;
}

exports.listHospitals = async (req, res) => {
  const filter = {};
  if (req.query.type === 'general' || req.query.type === 'specialised') filter.type = req.query.type;
  const hospitals = await Hospital.find(filter).sort({ city: 1, name: 1 }).lean();
  res.json({ count: hospitals.length, hospitals });
};

exports.searchHospitals = async (req, res) => {
  const lat = queryCoordinate(req.query.lat, 'lat', -90, 90);
  const lng = queryCoordinate(req.query.lng, 'lng', -180, 180);
  if (lat === null || lng === null) return res.status(400).json({ message: 'Both lat and lng query parameters are required.' });
  const treatment = typeof req.query.treatment === 'string' ? req.query.treatment.trim() : '';
  const speciality = typeof req.query.speciality === 'string' ? req.query.speciality.trim() : '';
  if (treatment.length > 100 || speciality.length > 100) return res.status(400).json({ message: 'treatment and speciality must be 100 characters or fewer.' });
  const terms = [...new Set([...speciality.split(','), treatment].map((value) => value.trim()).filter(Boolean))];
  const aliases = expandSpecialityTerms(terms);
  const primaryFilter = aliases.length ? { speciality: { $in: aliases.map((term) => new RegExp(escapeRegex(term), 'i')) } } : {};
  let hospitals = await Hospital.find(primaryFilter).lean();
  if (aliases.length && !hospitals.length) {
    const fallbackTerms = [...new Set([...aliases, treatment].filter(Boolean))];
    const fallbackFilter = { $or: fallbackTerms.flatMap((term) => {
      const regex = new RegExp(escapeRegex(term), 'i');
      return [{ specialties: regex }, { 'treatments.name': regex }];
    }) };
    hospitals = await Hospital.find(fallbackFilter).lean();
  }
  const airports = await Airport.find().lean();
  const withDistance = hospitals.map((hospital) => ({
    ...hospital,
    distanceKm: round(haversineKm(lat, lng, hospital.lat, hospital.lng)),
    treatmentCostRange: estimateTreatmentRange(hospital, [...terms, ...aliases]),
  }));
  const maxDistance = Math.max(1, ...withDistance.map((hospital) => hospital.distanceKm));
  const costs = withDistance.map((hospital) => (hospital.treatmentCostRange.min + hospital.treatmentCostRange.max) / 2);
  const minCost = costs.length ? Math.min(...costs) : 0;
  const maxCost = Math.max(1, ...costs);
  const results = withDistance.map((hospital) => {
    const ratingScore = (hospital.rating || 0) / 5 * 100;
    const distanceScore = (1 - hospital.distanceKm / maxDistance) * 100;
    const costMidpoint = (hospital.treatmentCostRange.min + hospital.treatmentCostRange.max) / 2;
    const costScore = maxCost === minCost ? 100 : (1 - (costMidpoint - minCost) / (maxCost - minCost)) * 100;
    const bedsScore = hospital.beds ? Math.min(100, hospital.beds / 1000 * 100) : 0;
    const accreditationScore = hospital.accreditation?.length ? Math.min(100, 65 + hospital.accreditation.length * 17.5) : 0;
    const capacityScore = (bedsScore + accreditationScore) / 2;
    const air = estimateAirTransfer(lat, lng, hospital, airports);
    return {
      ...hospital,
      matchScore: round(ratingScore * 0.4 + distanceScore * 0.3 + costScore * 0.2 + capacityScore * 0.1),
      estimatedAirAmbulance: air,
    };
  }).sort((a, b) => b.matchScore - a.matchScore).slice(0, 10);
  res.json({ count: results.length, hospitals: results, speciality: speciality || undefined, treatment: treatment || undefined });
};

exports.getHospital = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid hospital id.' });
  const hospital = await Hospital.findById(req.params.id);
  if (!hospital) return res.status(404).json({ message: 'Hospital not found.' });
  res.json({ hospital });
};

function escapeRegex(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function expandSpecialityTerms(terms) {
  const aliases = new Set(terms);
  const query = terms.join(' ').toLowerCase();
  const groups = [
    { words: ['heart', 'cardiac', 'bypass', 'valve', 'angioplasty'], terms: ['Cardiac'] },
    { words: ['stroke', 'brain', 'neuro', 'spinal', 'seizure', 'aneurysm'], terms: ['Neuro'] },
    { words: ['tumor', 'tumour', 'cancer', 'oncology', 'chemotherapy'], terms: ['Cancer'] },
    { words: ['accident', 'trauma', 'injury', 'burn', 'fracture'], terms: ['Trauma'] },
    { words: ['transplant', 'kidney', 'liver', 'organ'], terms: ['Transplant'] },
    { words: ['knee', 'hip', 'ortho', 'joint replacement'], terms: ['Ortho'] },
    { words: ['critical', 'icu', 'intensive care', 'ventilator'], terms: ['Critical care'] },
  ];
  groups.forEach((group) => {
    if (group.words.some((word) => query.includes(word))) group.terms.forEach((item) => aliases.add(item));
  });
  return [...aliases];
}

function estimateTreatmentRange(hospital, terms) {
  const treatments = hospital.treatments || [];
  const search = terms.join(' ').toLowerCase();
  const categories = [
    { key: 'cardiac', matcher: /cardiac/i },
    { key: 'trauma', matcher: /trauma/i },
    { key: 'neuro', matcher: /neuro/i },
  ];
  const requestedName = categories.find((category) => search.includes(category.key))?.matcher;
  let picked = requestedName ? treatments.filter((item) => requestedName.test(item.name)) : [];
  if (!picked.length) {
    picked = treatments.filter((item) => {
      const name = item.name.toLowerCase();
      if (search && name.split(/\s+/).some((word) => word.length > 3 && search.includes(word))) return true;
      return hospital.speciality && name.includes(hospital.speciality.toLowerCase());
    });
  }
  const range = picked.length ? picked : treatments;
  if (!range.length) return { min: 0, max: 0 };
  return {
    min: Math.min(...range.map((item) => item.minCost)),
    max: Math.max(...range.map((item) => item.maxCost)),
  };
}

function estimateAirTransfer(lat, lng, hospital, airports) {
  if (airports.length < 2) return null;
  const nearest = (pointLat, pointLng, excludedId) => airports
    .filter((airport) => String(airport._id) !== String(excludedId || ''))
    .map((airport) => ({ airport, distance: haversineKm(pointLat, pointLng, airport.lat, airport.lng) }))
    .sort((a, b) => a.distance - b.distance)[0];
  const departure = nearest(lat, lng);
  const arrival = nearest(hospital.lat, hospital.lng, departure.airport._id);
  const distanceKm = haversineKm(departure.airport.lat, departure.airport.lng, arrival.airport.lat, arrival.airport.lng);
  const subtotal = Math.round(distanceKm * pricing.airEstimateRatePerKm) + pricing.airBaseFee;
  return {
    fromAirport: { name: departure.airport.name, code: departure.airport.code },
    toAirport: { name: arrival.airport.name, code: arrival.airport.code },
    distanceKm: round(distanceKm),
    timeMinutes: round(distanceKm / pricing.airEstimateSpeedKmph * 60 + pricing.takeoffLandingMinutes),
    cost: subtotal + Math.round(subtotal * pricing.taxPercent / 100),
  };
}
