const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const PartnerOnboarding = require('../models/PartnerOnboarding');
const PublicListing = require('../models/PublicListing');
const AirOperator = require('../models/AirOperator');
const Hospital = require('../models/Hospital');
const Airport = require('../models/Airport');
const Fleet = require('../models/Fleet');
const { slug } = require('../services/publicListingService');

async function permission(onboarding) {
  let item = onboarding.checklist.find((entry) => entry.key === 'written_permission');
  if (!item) { onboarding.checklist.push({ key: 'written_permission', label: 'Written permission to list', done: true, evidenceReference: `DEMO-PUBLIC-LISTING-${onboarding.type}-${onboarding[onboarding.type]}` }); item = onboarding.checklist.at(-1); }
  else if (!item.done || !item.evidenceReference) { item.done = true; item.evidenceReference = item.evidenceReference || `DEMO-PUBLIC-LISTING-${onboarding.type}-${onboarding[onboarding.type]}`; }
  await onboarding.save();
  return item.evidenceReference;
}
async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  await mongoose.connect(process.env.MONGO_URI);
  let added = 0;
  for (const type of ['hospital', 'operator']) {
    const targetCount = type === 'hospital' ? 4 : 3;
    const rows = await PartnerOnboarding.find({ type, status: 'verified', [type]: { $ne: null } }).sort({ verifiedAt: 1 }).limit(100);
    let eligible = await PublicListing.countDocuments({ type, listed: true });
    for (const onboarding of rows) {
      if (eligible >= targetCount) break;
      if (await PublicListing.exists({ type, partner: onboarding[type] })) { eligible += 1; continue; }
      const org = type === 'hospital' ? await Hospital.findById(onboarding.hospital).lean() : await AirOperator.findById(onboarding.operator).lean();
      if (!org) continue;
      const permissionRef = await permission(onboarding);
      let capabilities = [];
      if (type === 'hospital') capabilities = (org.specialties || []).slice(0, 3);
      else {
        const [categories, airports] = await Promise.all([Fleet.distinct('aircraftType', { operator: org._id }), Airport.find({ _id: { $in: org.baseAirports || [] } }).select('city').lean()]);
        capabilities = [...new Set([...categories.slice(0, 2), ...airports.map((x) => x.city).slice(0, 2)])];
      }
      const displayName = type === 'hospital' ? org.name : org.companyName;
      await PublicListing.create({ type, partner: org._id, slug: slug(), listed: true, displayName, shortDescription: type === 'hospital' ? 'A healthcare facility with listed services for care coordination.' : 'An air transport operator with listed aircraft categories and base cities.', publicCapabilities: capabilities, listingPermissionRef: permissionRef, listedAt: new Date(), history: [{ listed: true, displayName, shortDescription: type === 'hospital' ? 'A healthcare facility with listed services for care coordination.' : 'An air transport operator with listed aircraft categories and base cities.', publicCapabilities: capabilities, listingPermissionRef: permissionRef, reason: 'Initial demo public listing seed.', at: new Date() }] });
      added += 1; eligible += 1;
    }
    if (eligible < targetCount) console.warn(`Public listing seed: found ${eligible} new eligible ${type} partner(s); ${targetCount} requested.`);
  }
  console.log(`Public listing seed complete: ${added} listings added. Existing listings unchanged.`);
}
run().catch((error) => { console.error(`Public listing seed failed: ${error.message}`); process.exitCode = 1; }).finally(async () => { if (mongoose.connection.readyState) await mongoose.disconnect(); });
