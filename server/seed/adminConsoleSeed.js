const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const AirOperator = require('../models/AirOperator');
require('../models/User');
require('../models/Hospital');
const HospitalAccount = require('../models/HospitalAccount');
const PartnerOnboarding = require('../models/PartnerOnboarding');

const requirements = {
  operator: [['aoc_or_permit', 'AOC or operating permit'], ['insurance', 'Insurance'], ['medical_crew_credentials', 'Medical crew credentials']],
  hospital: [['registration', 'Registration'], ['accreditation', 'Accreditation'], ['written_permission', 'Written permission to list']],
};
const stateFor = (index) => index % 3 === 0 ? 'verified' : index % 3 === 1 ? 'in_review' : 'revalidation_due';
function checklist(type, status, index) {
  return requirements[type].map(([key, label], itemIndex) => ({ key, label, done: status === 'verified' || (status === 'revalidation_due' && itemIndex < 2) || (status === 'in_review' && itemIndex === 0), evidenceReference: status === 'verified' || status === 'revalidation_due' ? `DEMO-${type.toUpperCase()}-${index + 1}-${key}` : '', expiresAt: status === 'revalidation_due' ? new Date(Date.now() - 10 * 86400000) : status === 'verified' ? new Date(Date.now() + 300 * 86400000) : null }));
}
async function seed() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  await mongoose.connect(process.env.MONGO_URI);
  const operators = await AirOperator.find({}).sort({ createdAt: 1 }).limit(8).lean();
  const accounts = await HospitalAccount.find({ active: true }).populate('hospital', '_id').populate('user', 'name phone').lean();
  const entries = [
    ...operators.map((org, i) => ({ type: 'operator', organization: org, index: i })),
    ...accounts.filter((a) => a.hospital).map((a, i) => ({ type: 'hospital', organization: a.hospital, contact: a.user, index: i })),
  ];
  let added = 0;
  for (const entry of entries) {
    const status = stateFor(entry.index);
    const field = entry.type;
    const already = await PartnerOnboarding.exists({ type: field, [field]: entry.organization._id });
    if (already) continue;
    await PartnerOnboarding.create({ type: field, [field]: entry.organization._id, draftName: entry.organization.companyName || entry.organization.name || '', contactPerson: entry.contact?.name || '', contactPhone: entry.contact?.phone || entry.organization.contactPhone || '', status, checklist: checklist(field, status, entry.index), verifiedAt: status === 'verified' ? new Date() : null, nextRevalidationAt: status === 'verified' ? new Date(Date.now() + 300 * 86400000) : status === 'revalidation_due' ? new Date(Date.now() - 10 * 86400000) : null, note: 'Seeded onboarding reference; existing partner operation remains active.', history: [{ action: 'seeded', reason: 'Initial Admin Console onboarding seed', at: new Date() }] });
    added += 1;
  }
  console.log(`Admin Console partner onboarding seeded: ${added} added, ${entries.length - added} already present. Existing partner operation unchanged.`);
}
seed().catch((error) => { console.error(`Admin Console seed failed: ${error.message}`); process.exitCode = 1; }).finally(async () => { if (mongoose.connection.readyState) await mongoose.disconnect(); });
