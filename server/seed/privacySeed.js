const mongoose = require('mongoose');
const defaults = [
  { dataClass: 'requester_identity', retainDays: 365, action: 'anonymise', legalHoldAware: true },
  { dataClass: 'booking_identity', retainDays: 365, action: 'anonymise', legalHoldAware: true },
  { dataClass: 'patient_summary', retainDays: 365, action: 'anonymise', legalHoldAware: true },
  { dataClass: 'locations', retainDays: 30, action: 'anonymise', legalHoldAware: true },
  { dataClass: 'referral_messages', retainDays: 365, action: 'anonymise', legalHoldAware: true },
  { dataClass: 'quote_details', retainDays: 365, action: 'anonymise', legalHoldAware: true },
  { dataClass: 'driver_location_fixes', retainDays: 30, action: 'delete', legalHoldAware: true },
  { dataClass: 'consent_records', retainDays: null, action: 'anonymise', legalHoldAware: true },
  { dataClass: 'audit_logs', retainDays: null, action: 'anonymise', legalHoldAware: true },
  { dataClass: 'notices', retainDays: null, action: 'anonymise', legalHoldAware: true },
];
async function seed() {
  require('dotenv').config(); const RetentionPolicy = require('../models/RetentionPolicy'); const PrivacyRequest = require('../models/PrivacyRequest'); const User = require('../models/User');
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not configured.'); await mongoose.connect(process.env.MONGO_URI);
  for (const policy of defaults) await RetentionPolicy.updateOne({ dataClass: policy.dataClass }, { $setOnInsert: policy }, { upsert: true });
  const riders = await User.find({ role: 'rider' }).sort({ createdAt: 1 }).limit(2).select('_id').lean();
  const samples = riders.length ? [{ user: riders[0]._id, type: 'access', details: 'Demo privacy request: access' }, { user: (riders[1] || riders[0])._id, type: 'grievance', details: 'Demo privacy request: grievance' }] : [];
  for (const item of samples) await PrivacyRequest.updateOne({ user: item.user, type: item.type, details: item.details }, { $setOnInsert: { ...item, dueAt: new Date(Date.now() + 30 * 86400000), timeline: [{ status: 'received', note: 'Seeded demo request', at: new Date() }] } }, { upsert: true });
  console.log(`Privacy seed complete: ${defaults.length} default policies ensured; ${samples.length} demo requests ensured.`); await mongoose.disconnect();
}
module.exports = { policies: defaults, seed };
if (require.main === module) seed().catch((error) => { console.error(error.message); process.exitCode = 1; });
