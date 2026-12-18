const crypto = require('crypto');
const mongoose = require('mongoose');
const PrivacyNotice = require('../models/PrivacyNotice');
const ConsentRecord = require('../models/ConsentRecord');
const ConsentReview = require('../models/ConsentReview');
const { logAdminAction } = require('./adminAuditService');

const types = ['privacy', 'terms', 'disclaimer'];
const relationships = ['self', 'spouse', 'parent', 'child', 'relative', 'friend', 'hospital staff', 'other'];
let writeQueue = Promise.resolve();
function stableFields(value, previousHash = value.previousHash || '') {
  return { sequence: Number(value.sequence), booking: String(value.booking || ''), bookingRef: String(value.bookingRef || ''), quote: String(value.quote || ''), quoteRef: String(value.quoteRef || ''), user: String(value.user || ''), noticeVersions: Object.fromEntries(types.map((type) => [type, String(value.noticeVersions?.[type] || '')])), purposes: [...(value.purposes || [])].sort(), givenBy: value.givenBy, relationship: value.relationship, basis: value.basis, emergencyNote: value.emergencyNote || '', method: value.method, appVersion: value.appVersion || '', at: new Date(value.at).toISOString(), previousHash };
}
function hashFields(fields) { return crypto.createHash('sha256').update(JSON.stringify(fields)).digest('hex'); }
async function validatePayload(payload, userId) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { error: 'Consent information is required before continuing.' };
  const emergency = payload.basis === 'emergency_authority' || payload.emergency === true;
  if (payload.basis && !['consent', 'emergency_authority'].includes(payload.basis)) return { error: 'Choose a valid consent basis.' };
  if (!['patient', 'representative'].includes(payload.givenBy) || !relationships.includes(payload.relationship)) return { error: 'Select who is submitting and their relationship.' };
  if ((payload.givenBy === 'patient' && payload.relationship !== 'self') || (payload.givenBy === 'representative' && payload.relationship === 'self')) return { error: 'Choose a relationship that matches who is submitting.' };
  const emergencyNote = typeof payload.emergencyNote === 'string' ? payload.emergencyNote.trim() : '';
  if (emergency && (!emergencyNote || emergencyNote.length > 500)) return { error: 'Add a short note explaining the emergency authority.' };
  const notices = await PrivacyNotice.find({ type: { $in: types }, active: true, language: 'en' }).select('type version').lean();
  const noticeVersions = Object.fromEntries(types.map((type) => [type, String(notices.find((n) => n.type === type)?.version || 'unavailable')]));
  if (!emergency) {
    const checked = Array.isArray(payload.purposes) ? [...new Set(payload.purposes)] : [];
    if (types.some((type) => !checked.includes(type))) return { error: 'Please accept all three notices, or choose the emergency option.' };
    if (types.some((type) => String(payload.noticeVersions?.[type] || '') !== noticeVersions[type]) || types.some((type) => noticeVersions[type] === 'unavailable')) return { error: 'The notices changed or are unavailable. Refresh the notices and review them before continuing.' };
    return { value: { user: userId, noticeVersions, purposes: types, givenBy: payload.givenBy, relationship: payload.relationship, basis: 'consent', emergencyNote: '', method: payload.method === 'android app' ? 'android app' : 'web', appVersion: typeof payload.appVersion === 'string' ? payload.appVersion.trim().slice(0, 40) : '' } };
  }
  return { value: { user: userId, noticeVersions, purposes: [], givenBy: payload.givenBy, relationship: payload.relationship, basis: 'emergency_authority', emergencyNote, method: payload.method === 'android app' ? 'android app' : 'web', appVersion: typeof payload.appVersion === 'string' ? payload.appVersion.trim().slice(0, 40) : '' } };
}
async function recordConsent(payload, target, actor) {
  const prepared = await validatePayload(payload, actor?._id || actor);
  if (prepared.error) { const e = new Error(prepared.error); e.status = 400; throw e; }
  const perform = async () => {
    const prior = await ConsentRecord.findOne().sort({ sequence: -1 }).select('sequence hash').lean();
    const at = new Date(); const previousHash = prior?.hash || '';
    const fields = stableFields({ sequence: (prior?.sequence || 0) + 1, ...target, ...prepared.value, at, previousHash }, previousHash);
    const record = await ConsentRecord.create({ ...fields, booking: target.booking || null, quote: target.quote || null, hash: hashFields(fields) });
    await logAdminAction({ actor, action: 'consent.created', targetType: target.booking ? 'booking' : 'quote', targetId: target.bookingRef || target.quoteRef || target.booking || target.quote, reason: prepared.value.basis === 'emergency_authority' ? 'Emergency authority consent recorded; review required.' : 'Rider consent recorded.', after: { basis: prepared.value.basis, noticeVersions: prepared.value.noticeVersions, consentId: record._id }, ip: '' });
    return record;
  };
  const current = writeQueue.then(perform, perform); writeQueue = current.catch(() => {}); return current;
}
function verifyRecords(records) {
  let priorHash = ''; let expected = 1;
  for (const record of records) {
    const raw = record.toObject ? record.toObject() : record;
    const fields = stableFields(raw, priorHash); const expectedHash = hashFields(fields);
    if (Number(raw.sequence) !== expected || (raw.previousHash || '') !== priorHash || raw.hash !== expectedHash) return { valid: false, firstBrokenLink: { sequence: raw.sequence, consentId: String(raw._id || ''), expectedSequence: expected } };
    priorHash = raw.hash; expected += 1;
  }
  return { valid: true, recordsChecked: records.length, lastHash: priorHash || null };
}
async function verifyChain() {
  let priorHash = ''; let expected = 1;
  const cursor = ConsentRecord.find().sort({ sequence: 1 }).lean().cursor();
  for await (const record of cursor) {
    const fields = stableFields(record, priorHash); const expectedHash = hashFields(fields);
    if (Number(record.sequence) !== expected || (record.previousHash || '') !== priorHash || record.hash !== expectedHash) return { valid: false, firstBrokenLink: { sequence: record.sequence, consentId: String(record._id || ''), expectedSequence: expected } };
    priorHash = record.hash; expected += 1;
  }
  return { valid: true, recordsChecked: expected - 1, lastHash: priorHash || null };
}
async function riderRecords(userId) { return ConsentRecord.find({ user: userId }).sort({ at: -1 }).select('-__v').lean(); }
async function riderBookingConsent(userId, bookingId) { if (!mongoose.isValidObjectId(bookingId)) return null; return ConsentRecord.findOne({ user: userId, booking: bookingId }).sort({ at: -1 }).select('booking bookingRef noticeVersions at basis').lean(); }
async function adminRecords({ emergencyOnly = false } = {}) {
  const filter = emergencyOnly ? { basis: 'emergency_authority' } : {};
  const records = await ConsentRecord.find(filter).sort({ at: -1 }).limit(300).select('sequence booking bookingRef quote quoteRef basis relationship noticeVersions at user hash').lean();
  const reviews = await ConsentReview.aggregate([{ $match: { consent: { $in: records.map((r) => r._id) } } }, { $sort: { at: -1 } }, { $group: { _id: '$consent', review: { $first: '$$ROOT' } } }]);
  const reviewById = new Map(reviews.map((r) => [String(r._id), r.review]));
  return records.map((record) => ({ ...record, reviewStatus: reviewById.has(String(record._id)) ? 'reviewed' : record.basis === 'emergency_authority' ? 'needs_review' : 'not_required', review: reviewById.get(String(record._id)) || null }));
}
module.exports = { types, validatePayload, recordConsent, verifyRecords, verifyChain, riderRecords, riderBookingConsent, adminRecords };
