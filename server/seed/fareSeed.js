const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const PricingRule = require('../models/PricingRule');

const seedRules = [
  { name: 'Default', version: 1, aeromedFixedShare: 25000 },
  { name: 'Distance band 0-500 km', version: 1, distanceBand: { minKm: 0, maxKm: 500 }, aeromedFixedShare: 15000 },
  { name: 'Distance band 500-1500 km', version: 1, distanceBand: { minKm: 500, maxKm: 1500 }, aeromedFixedShare: 25000 },
  { name: 'Distance band 1500+ km', version: 1, distanceBand: { minKm: 1500 }, aeromedFixedShare: 40000 },
];

async function seedFareRules() {
  for (const rule of seedRules) await PricingRule.updateOne({ name: rule.name, version: rule.version }, { $setOnInsert: { ...rule, active: true, createdBy: 'fare-seed' } }, { upsert: true, runValidators: true });
}

if (require.main === module) {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  mongoose.connect(process.env.MONGO_URI).then(seedFareRules).then(() => mongoose.disconnect()).catch((error) => { console.error(error); process.exitCode = 1; });
}
module.exports = { seedFareRules, seedRules };
