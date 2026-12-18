const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const PrivacyNotice = require('../models/PrivacyNotice');

const drafts = [
  { type: 'privacy', title: 'Privacy notice', purposes: ['Coordinate the requested transfer', 'Share relevant information with the selected hospital and care team'], body: 'Draft, pending legal review.\n\nWe use the minimum information you provide to arrange and coordinate the requested ambulance transfer. Relevant details may be shared with the selected hospital and care team for this purpose.\n\nYou may ask the service administrator about access, correction or deletion requests, subject to legal and operational recordkeeping requirements.' },
  { type: 'terms', title: 'Terms of service', purposes: ['Use the ambulance coordination service'], body: 'Draft, pending legal review.\n\nBy requesting a transfer, you ask the service to coordinate ambulance and hospital communication. The service does not replace emergency services, a treating clinician or hospital admission decisions.\n\nYou may contact the administrator with questions about these terms.' },
  { type: 'disclaimer', title: 'Service disclaimer', purposes: ['Acknowledge service limitations'], body: 'Draft, pending legal review.\n\nEstimates are not guaranteed. Dispatch is not guaranteed. Availability and prices are indicative and can change. Clinical decisions remain the responsibility of doctors and treating hospitals. In an emergency, contact local emergency services.' },
];
async function seed() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  await mongoose.connect(process.env.MONGO_URI);
  let added = 0;
  for (const draft of drafts) if (!await PrivacyNotice.exists({ type: draft.type, language: 'en' })) { await PrivacyNotice.create({ ...draft, version: 1, language: 'en', effectiveFrom: new Date(), active: true, createdBy: null }); added += 1; }
  console.log(`Consent notice seed complete: ${added} draft notices added; existing notice versions preserved.`);
}
seed().catch((error) => { console.error(`Consent notice seed failed: ${error.message}`); process.exitCode = 1; }).finally(async () => { if (mongoose.connection.readyState) await mongoose.disconnect(); });
