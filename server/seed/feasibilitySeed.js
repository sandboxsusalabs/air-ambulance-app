const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const FeasibilityTemplate = require('../models/FeasibilityTemplate');
const { variants } = require('../config/feasibility');

async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required.');
  await mongoose.connect(process.env.MONGO_URI);
  for (const variant of variants) {
    const exists = await FeasibilityTemplate.exists({ name: variant.name, missionType: variant.missionType, operator: null, version: 1 });
    if (!exists) await FeasibilityTemplate.create({ ...variant, operator: null, version: 1, active: true, reason: 'Seeded initial feasibility template' });
  }
  console.log(`Feasibility templates ready (${variants.length} seeded versions).`);
}
run().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
