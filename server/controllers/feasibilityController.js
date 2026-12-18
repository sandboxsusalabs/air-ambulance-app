const mongoose = require('mongoose');
const AirOperator = require('../models/AirOperator');
const Booking = require('../models/Booking');
const Duty = require('../models/Duty');
const Quote = require('../models/Quote');
const FeasibilityTemplate = require('../models/FeasibilityTemplate');
const FeasibilityCheck = require('../models/FeasibilityCheck');
const AdminAuditEvent = require('../models/AdminAuditEvent');
const { logAdminAction } = require('../services/adminAuditService');
const service = require('../services/feasibilityService');
const config = require('../config/feasibility');
const { getSetting, clearSettingCache } = require('../services/settingService');
const realtime = require('../services/realtimeService');
const groups = new Set(config.groups);

function sendError(res, result) { return res.status(result.status || 400).json({ message: result.error }); }
function validateTemplate(input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const missionType = typeof input?.missionType === 'string' && input.missionType.trim() ? input.missionType.trim() : 'all';
  const items = Array.isArray(input?.items) ? input.items : [];
  if (!name || name.length > 120 || missionType.length > 60 || items.length < 1 || items.length > 40) return { error: 'Provide a template name, mission type and 1 to 40 items.' };
  const keys = new Set();
  const clean = [];
  for (const item of items) {
    const key = typeof item?.key === 'string' ? item.key.trim() : '';
    const label = typeof item?.label === 'string' ? item.label.trim() : '';
    const group = typeof item?.group === 'string' ? item.group : '';
    const helpText = typeof item?.helpText === 'string' ? item.helpText.trim() : '';
    if (!/^[a-z0-9_]{2,64}$/.test(key) || keys.has(key) || !label || label.length > 180 || !groups.has(group) || helpText.length > 500 || typeof item?.required !== 'boolean') return { error: 'Every item needs a unique key, label, valid group, help text and required flag.' };
    keys.add(key); clean.push({ key, label, group, required: item.required, helpText });
  }
  return { name, missionType, operator: input.operator || null, items: clean };
}
async function operatorIdFor(user) { const operator = await AirOperator.findOne({ users: user._id }).select('_id').lean(); return operator?._id || null; }
exports.operatorBooking = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.bookingId)) return res.status(400).json({ message: 'Invalid booking id.' });
  const check = await service.operatorBookingCheck(req.params.bookingId, req.user);
  if (!check) return res.status(404).json({ message: 'Feasibility checklist is not available for this assigned air duty yet.' });
  res.json({ check });
};
exports.operatorQuote = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.quoteId)) return res.status(400).json({ message: 'Invalid quote id.' });
  const operatorId = await operatorIdFor(req.user); if (!operatorId) return res.status(404).json({ message: 'Operator profile not found.' });
  const quote = await Quote.findOne({ _id: req.params.quoteId, operator: operatorId }).select('_id missionType').lean();
  if (!quote) return res.status(404).json({ message: 'Quote request not found.' });
  let check = await FeasibilityCheck.findOne({ quote: quote._id, operator: operatorId });
  if (!check) check = await service.createForQuote(quote._id, operatorId, req.user._id);
  check = await FeasibilityCheck.findById(check._id).populate('template').lean();
  res.json({ check: service.progressView(check) });
};
exports.updateItem = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.checkId)) return res.status(400).json({ message: 'Invalid checklist id.' });
  const result = await service.setItem(req.params.checkId, req.user, req.params.key, req.body?.state, req.body?.note ?? '');
  if (result.error) return sendError(res, result);
  res.json(result);
};
exports.decide = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.checkId)) return res.status(400).json({ message: 'Invalid checklist id.' });
  const result = await service.decide(req.params.checkId, req.user, req.body?.overall, req.body?.decisionNote ?? '');
  if (result.error) return sendError(res, result);
  res.json(result);
};
exports.riderStatus = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.bookingId)) return res.status(400).json({ message: 'Invalid booking id.' });
  const booking = await Booking.findOne({ _id: req.params.bookingId, rider: req.user._id }).select('_id').lean();
  if (!booking) return res.status(404).json({ message: 'Booking not found.' });
  const exists = await FeasibilityCheck.exists({ booking: booking._id, overall: 'not_cleared' });
  res.json({ message: exists ? 'The operator is reviewing operational feasibility. We will update you.' : '' });
};
exports.adminList = async (req, res) => {
  const filter = {}; if (config.overall.includes(req.query.status)) filter.overall = req.query.status;
  const checks = await FeasibilityCheck.find(filter).populate('template').populate('operator', 'companyName').populate('booking', 'reference').populate('airDuty', 'legIndex').sort({ updatedAt: -1 }).limit(300).lean();
  const rows = checks.map((check) => {
    const templateItems = check.template?.items || []; const state = new Map((check.items || []).map((item) => [item.key, item.state]));
    return { _id: check._id, booking: check.booking, airDuty: check.airDuty, quote: check.quote, operator: check.operator, templateVersion: check.templateVersion, overall: check.overall, failedItems: templateItems.filter((item) => state.get(item.key) === 'fail').map((item) => ({ key: item.key, label: item.label, note: check.items.find((v) => v.key === item.key)?.note || '' })), decisionNote: check.decisionNote || '', disclaimer: check.disclaimer, updatedAt: check.updatedAt };
  });
  res.json({ checks: rows });
};
exports.adminTemplates = async (_req, res) => res.json({ templates: await FeasibilityTemplate.find().populate('operator', 'companyName').sort({ name: 1, missionType: 1, version: -1 }).lean() });
exports.createTemplateVersion = async (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 500) return res.status(400).json({ message: 'A reason of 3 to 500 characters is required.' });
  const clean = validateTemplate(req.body); if (clean.error) return res.status(400).json({ message: clean.error });
  if (clean.missionType !== 'all' && !require('../config/missionTypes').missionTypes.some((type) => type.key === clean.missionType)) return res.status(400).json({ message: 'Choose a configured mission type or all.' });
  if (clean.operator && !await AirOperator.exists({ _id: clean.operator })) return res.status(400).json({ message: 'Operator not found.' });
  const prior = await FeasibilityTemplate.find({ name: clean.name, missionType: clean.missionType, operator: clean.operator }).sort({ version: -1 }).lean();
  const template = await FeasibilityTemplate.create({ ...clean, version: (prior[0]?.version || 0) + 1, active: false, createdBy: req.user._id, reason });
  await FeasibilityTemplate.updateMany({ _id: { $in: prior.map((x) => x._id) }, active: true }, { $set: { active: false } });
  template.active = true; await template.save();
  await logAdminAction({ actor: req.user, action: 'feasibility_template.create_version', targetType: 'FeasibilityTemplate', targetId: template._id, reason, before: { activeVersions: prior.map((x) => ({ id: String(x._id), version: x.version })) }, after: { version: template.version, active: true } });
  res.status(201).json({ template });
};
exports.activateTemplate = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid template id.' });
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 500) return res.status(400).json({ message: 'A reason of 3 to 500 characters is required.' });
  const target = await FeasibilityTemplate.findById(req.params.id); if (!target) return res.status(404).json({ message: 'Template not found.' });
  const before = { active: target.active, version: target.version };
  await FeasibilityTemplate.updateMany({ name: target.name, missionType: target.missionType, operator: target.operator, active: true }, { $set: { active: false } });
  target.active = true; await target.save();
  await logAdminAction({ actor: req.user, action: 'feasibility_template.activate', targetType: 'FeasibilityTemplate', targetId: target._id, reason, before, after: { active: true, version: target.version } });
  res.json({ template: target });
};
exports.adminGate = async (req, res) => {
  const value = await getSetting('FEASIBILITY_GATE', 'false');
  res.json({ enabled: value === true || value === 'true' });
};
exports.setAdminGate = async (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 500 || !['true','false'].includes(req.body?.value)) return res.status(400).json({ message: 'Choose On or Off and provide a reason.' });
  const Setting = require('../models/Setting'); const existing = await Setting.findOne({ key: 'FEASIBILITY_GATE' }); const before = existing?.value ?? 'false';
  const row = existing || new Setting({ key: 'FEASIBILITY_GATE', type: 'text', description: 'Require a cleared operational feasibility checklist before the operator departs or enters flight.', value: 'false' });
  row.value = req.body.value; row.type = 'text'; row.description = 'Require a cleared operational feasibility checklist before the operator departs or enters flight.'; row.updatedBy = req.user._id; row.updatedAt = new Date(); await row.save(); clearSettingCache('FEASIBILITY_GATE');
  await logAdminAction({ actor: req.user, action: 'feasibility_gate.update', targetType: 'setting', targetId: 'FEASIBILITY_GATE', reason, before: { value: before }, after: { value: row.value } });
  res.json({ enabled: row.value === 'true' });
};
exports.gateEnabled = async () => { const value = await getSetting('FEASIBILITY_GATE', 'false'); return value === true || value === 'true'; };
exports.notClearedCount = async () => FeasibilityCheck.countDocuments({ overall: 'not_cleared' });
exports.templatesConfig = config;
