const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Setting = require('../models/Setting');
const Template = require('../models/NotificationTemplate');
const defaults = require('../config/adminSettings');
const templates = [
  { key: 'quote.requested', channel: 'inapp', subject: 'Quote request received', body: 'A quote request is ready for review.', active: true },
  { key: 'referral.received', channel: 'inapp', subject: 'Hospital referral received', body: 'A new referral is waiting for your response.', active: true },
  { key: 'partner.revalidation', channel: 'email', subject: 'Partner revalidation reminder', body: 'Partner evidence review is due. Please contact your administrator.', active: true },
];
async function seed() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  await mongoose.connect(process.env.MONGO_URI);
  for (const item of defaults) await Setting.updateOne({ key: item.key }, { $setOnInsert: item }, { upsert: true });
  for (const item of templates) await Template.updateOne({ key: item.key }, { $setOnInsert: item }, { upsert: true });
  console.log(`Admin Console defaults ready: ${defaults.length} settings and ${templates.length} templates checked; existing values preserved.`);
}
seed().catch((e) => { console.error(`Admin Console defaults seed failed: ${e.message}`); process.exitCode = 1; }).finally(async () => { if (mongoose.connection.readyState) await mongoose.disconnect(); });
