const OperatorDocument = require('../models/OperatorDocument');
const config = require('../config/operatorPortal');
async function statusFor(filter, required) {
  const docs = await OperatorDocument.find(filter).select('type status expiresAt').lean();
  let attention = false;
  for (const type of required) {
    const rows = docs.filter((d) => d.type === type);
    const current = rows.filter((d) => d.status === 'approved' && (!d.expiresAt || d.expiresAt > new Date()));
    if (current.length) {
      if (current.some((d) => d.expiresAt && d.expiresAt <= new Date(Date.now() + 30 * 86400000))) attention = true;
      continue;
    }
    if (rows.some((d) => d.status === 'pending_review')) { attention = true; continue; }
    return 'non_compliant';
  }
  return attention ? 'attention' : 'compliant';
}
async function complianceDetails(filter, required) {
  const docs = await OperatorDocument.find(filter).select('type status expiresAt').lean();
  const now = new Date();
  const issues = required.filter((type) => !docs.some((doc) => doc.type === type && doc.status === 'approved' && (!doc.expiresAt || doc.expiresAt > now))).map((type) => ({ type, reason: docs.some((doc) => doc.type === type && (doc.status === 'expired' || (doc.expiresAt && doc.expiresAt <= now))) ? 'expired' : 'missing_or_unapproved' }));
  return { status: await statusFor(filter, required), required, issues };
}
async function operatorCompliance(operatorId) { return statusFor({ operator: operatorId, aircraft: null }, config.requiredOperatorDocuments); }
async function aircraftCompliance(operatorId, aircraftId) { return statusFor({ operator: operatorId, aircraft: aircraftId }, config.requiredAircraftDocuments); }
async function hasExpiredRequiredDocuments(operatorId, aircraftId) {
  const types = aircraftId ? [...new Set([...config.requiredOperatorDocuments, ...config.requiredAircraftDocuments])] : config.requiredOperatorDocuments;
  const filter = { operator: operatorId, type: { $in: types }, $and: [{ $or: [{ status: 'expired' }, { expiresAt: { $lt: new Date() } }] }, ...(aircraftId ? [{ $or: [{ aircraft: aircraftId }, { aircraft: null }] }] : [{ aircraft: null }])] };
  return Boolean(await OperatorDocument.exists(filter));
}
module.exports = { operatorCompliance, aircraftCompliance, complianceDetails, hasExpiredRequiredDocuments };
