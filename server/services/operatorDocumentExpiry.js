const OperatorDocument = require('../models/OperatorDocument');
const DocumentExpiryAlert = require('../models/DocumentExpiryAlert');
const AirOperator = require('../models/AirOperator');
const config = require('../config/operatorPortal');
const realtime = require('./realtimeService');

async function dailySweep() {
  const now = new Date();
  await OperatorDocument.updateMany({ status: { $in: ['approved', 'pending_review'] }, expiresAt: { $lt: now } }, { $set: { status: 'expired' } });
  const docs = await OperatorDocument.find({ $or: [{ expiresAt: { $gte: now, $lte: new Date(now.getTime() + 30 * 86400000) } }, { status: 'expired', expiresAt: { $lt: now } }] }).select('operator title expiresAt').lean();
  for (const doc of docs) {
    const days = Math.max(0, Math.ceil((new Date(doc.expiresAt) - now) / 86400000));
    if (!config.expiryAlertDays.includes(days)) continue;
    let alert;
    try { alert = await DocumentExpiryAlert.updateOne({ document: doc._id, expiryAt: doc.expiresAt, days }, { $setOnInsert: { sentAt: now } }, { upsert: true }); }
    catch (error) { if (error.code === 11000) continue; throw error; }
    if (!alert.upsertedCount) continue;
    const operator = await AirOperator.findById(doc.operator).select('users companyName').lean();
    for (const user of operator?.users || []) realtime.emitToUser(user, 'operator:document-expiry', { title: doc.title, days, expiresAt: doc.expiresAt });
    realtime.emitToAdmins('operator:document-expiry', { documentId: String(doc._id), operator: operator?.companyName, days, expiresAt: doc.expiresAt });
  }
}
module.exports = { dailySweep };
