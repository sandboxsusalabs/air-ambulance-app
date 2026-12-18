const FeasibilityTemplate = require('../models/FeasibilityTemplate');
const FeasibilityCheck = require('../models/FeasibilityCheck');
const Booking = require('../models/Booking');
const Duty = require('../models/Duty');
const Quote = require('../models/Quote');
const AirOperator = require('../models/AirOperator');
const config = require('../config/feasibility');
const realtime = require('./realtimeService');

async function templateFor(operatorId, missionType = 'all') {
  const queries = [
    { operator: operatorId, missionType, active: true },
    { operator: null, missionType, active: true },
    { operator: operatorId, missionType: 'all', active: true },
    { operator: null, missionType: 'all', active: true },
  ];
  for (const query of queries) { const found = await FeasibilityTemplate.findOne(query).sort({ version: -1, createdAt: -1 }).lean(); if (found) return found; }
  return null;
}
function freshItems(template) { return (template.items || []).map((item) => ({ key: item.key, state: 'pending', note: '', checkedBy: null, checkedAt: null })); }
async function createFrom(template, refs, operatorId, userId = null) {
  const query = refs.quote ? { quote: refs.quote } : { booking: refs.booking, airDuty: refs.airDuty };
  let check = await FeasibilityCheck.findOne(query);
  if (check) return check;
  try {
    check = await FeasibilityCheck.create({ ...refs, operator: operatorId, template: template._id, templateVersion: template.version, items: freshItems(template), disclaimer: config.disclaimer, timeline: [{ action: 'created', by: userId, role: userId ? 'operator' : 'system', overall: 'not_started' }] });
  } catch (error) { if (error.code !== 11000) throw error; check = await FeasibilityCheck.findOne(query); }
  return check;
}
async function createForDuty(dutyLike) {
  const duty = await Duty.findById(dutyLike?._id || dutyLike).lean();
  if (!duty || duty.type !== 'air' || duty.legIndex !== 2 || duty.assignedTo?.kind !== 'operator') return null;
  const booking = await Booking.findById(duty.booking).select('missionType').lean();
  const template = await templateFor(duty.assignedTo.ref, booking?.missionType || 'all');
  if (!template) throw new Error('No active operational feasibility template is available.');
  return createFrom(template, { booking: duty.booking, airDuty: duty._id }, duty.assignedTo.ref);
}
async function createForQuote(quoteId, operatorId, userId) {
  const quote = await Quote.findOne({ _id: quoteId, operator: operatorId }).select('missionType').lean();
  if (!quote) return null;
  const template = await templateFor(operatorId, quote.missionType || 'all');
  if (!template) throw new Error('No active operational feasibility template is available.');
  return createFrom(template, { quote: quoteId }, operatorId, userId);
}
function validateNote(note) {
  if (typeof note !== 'string' || note.length > 500) return 'Notes must be 500 characters or fewer.';
  if (/(?:\+?\d[\d ()-]{6,}\d)/.test(note)) return 'Do not enter a patient phone number in checklist notes.';
  return '';
}
async function validateMissionNote(check, note) {
  const invalid = validateNote(note); if (invalid) return invalid;
  let person = null;
  if (check.booking) person = await Booking.findById(check.booking).select('patient.name patient.phone').lean();
  else if (check.quote) person = await Quote.findById(check.quote).select('mission.patient.name mission.patient.phone').lean();
  const data = person?.patient || person?.mission?.patient || {};
  const normalized = note.toLowerCase().replace(/\s+/g, ' ');
  if (typeof data.name === 'string' && data.name.trim().length >= 4 && normalized.includes(data.name.trim().toLowerCase())) return 'Do not enter the patient name in checklist notes.';
  const phone = String(data.phone || '').replace(/\D/g, '');
  if (phone.length >= 7 && note.replace(/\D/g, '').includes(phone)) return 'Do not enter the patient phone in checklist notes.';
  return '';
}
async function operatorFor(userId) { return AirOperator.findOne({ users: userId }).select('_id').lean(); }
async function ownedCheck(checkId, user) {
  const operator = await operatorFor(user._id);
  if (!operator) return null;
  return FeasibilityCheck.findOne({ _id: checkId, operator: operator._id }).populate('template');
}
function progressView(check) {
  if (!check) return null;
  const templateItems = (check.template?.items || []).map((item) => item.toObject ? item.toObject() : item);
  const values = new Map((check.items || []).map((item) => [item.key, item]));
  return { _id: check._id, booking: check.booking, airDuty: check.airDuty, quote: check.quote, templateVersion: check.templateVersion, overall: check.overall, clearedAt: check.clearedAt, decisionNote: check.decisionNote || '', disclaimer: check.disclaimer, progress: { total: templateItems.length, complete: templateItems.filter((item) => { const state = values.get(item.key)?.state; return state === 'pass' || state === 'fail' || state === 'not_applicable'; }).length, required: templateItems.filter((item) => item.required).length, requiredComplete: templateItems.filter((item) => item.required && ['pass','not_applicable'].includes(values.get(item.key)?.state)).length }, items: templateItems.map((item) => ({ ...item, ...(values.get(item.key) || { state: 'pending', note: '' }) })) };
}
async function setItem(checkId, user, key, state, note) {
  const check = await ownedCheck(checkId, user);
  if (!check) return { error: 'Feasibility checklist not found.', status: 404 };
  if (!config.states.includes(state)) return { error: 'Choose Pass, Fail, N/A or Pending.', status: 400 };
  const issue = await validateMissionNote(check, note ?? ''); if (issue) return { error: issue, status: 400 };
  const templateItem = check.template.items.find((item) => item.key === key);
  if (!templateItem) return { error: 'Checklist item not found.', status: 404 };
  const current = check.items.find((item) => item.key === key);
  const priorState = current?.state || 'pending'; const now = new Date();
  current.state = state; current.note = (note || '').trim(); current.checkedBy = user._id; current.checkedAt = now;
  check.overall = check.items.some((item) => item.state !== 'pending') ? 'in_progress' : 'not_started';
  check.clearedBy = null; check.clearedAt = null; check.decisionNote = '';
  check.timeline.push({ action: 'item_updated', at: now, by: user._id, role: user.role, itemKey: key, fromState: priorState, toState: state, overall: check.overall });
  await check.save();
  return { check: progressView(await FeasibilityCheck.findById(check._id).populate('template').lean()) };
}
async function decide(checkId, user, overall, decisionNote = '') {
  const check = await ownedCheck(checkId, user);
  if (!check) return { error: 'Feasibility checklist not found.', status: 404 };
  if (!['cleared','not_cleared'].includes(overall)) return { error: 'Choose Cleared or Not cleared.', status: 400 };
  const noteError = await validateMissionNote(check, decisionNote); if (noteError) return { error: noteError, status: 400 };
  const required = check.template.items.filter((item) => item.required);
  const states = new Map(check.items.map((item) => [item.key, item.state]));
  if (overall === 'cleared' && required.some((item) => !['pass','not_applicable'].includes(states.get(item.key)))) return { error: 'Cannot clear this checklist: every required item must be Pass or N/A.', status: 409 };
  if (overall === 'not_cleared' && decisionNote.trim().length < 3) return { error: 'A decision note is required when marking not cleared.', status: 400 };
  const now = new Date(); check.overall = overall; check.decisionNote = decisionNote.trim(); check.clearedBy = overall === 'cleared' ? user._id : null; check.clearedAt = overall === 'cleared' ? now : null;
  check.timeline.push({ action: overall, at: now, by: user._id, role: user.role, note: check.decisionNote, overall }); await check.save();
  if (overall === 'cleared' && check.airDuty) {
    await Duty.updateOne({ _id: check.airDuty, booking: check.booking }, { $push: { timeline: { status: 'feasibility_cleared', at: now, by: user._id } } });
  }
  if (overall === 'not_cleared') {
    const booking = check.booking ? await Booking.findById(check.booking).select('rider reference').lean() : null;
    const alert = { checkId: String(check._id), bookingRef: booking?.reference || 'Quote request', decisionNote: check.decisionNote, operatorId: String(check.operator) };
    realtime.emitToAdmins('feasibility:not_cleared', alert);
    if (booking?.rider) realtime.emitToUser(booking.rider, 'feasibility:status', { bookingId: String(booking._id), message: 'The operator is reviewing operational feasibility. We will update you.' });
  }
  return { check: progressView(await FeasibilityCheck.findById(check._id).populate('template').lean()) };
}
async function operatorBookingCheck(bookingId, user) {
  const operator = await operatorFor(user._id); if (!operator) return null;
  const duty = await Duty.findOne({ booking: bookingId, legIndex: 2, type: 'air', 'assignedTo.kind': 'operator', 'assignedTo.ref': operator._id }).select('_id').lean();
  if (!duty) return null;
  const check = await FeasibilityCheck.findOne({ booking: bookingId, airDuty: duty._id, operator: operator._id }).populate('template').lean();
  return progressView(check);
}
async function operatorQuoteCheck(quoteId, user) {
  const operator = await operatorFor(user._id); if (!operator) return null;
  const check = await FeasibilityCheck.findOne({ quote: quoteId, operator: operator._id }).populate('template').lean();
  return progressView(check);
}
module.exports = { templateFor, createForDuty, createForQuote, progressView, setItem, decide, operatorFor, operatorBookingCheck, operatorQuoteCheck };
