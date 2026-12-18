const mongoose = require('mongoose');
const User = require('../models/User');
const AirOperator = require('../models/AirOperator');
const Hospital = require('../models/Hospital');
const HospitalAccount = require('../models/HospitalAccount');
const HospitalProfile = require('../models/HospitalProfile');
const PartnerOnboarding = require('../models/PartnerOnboarding');
const { logAdminAction } = require('../services/adminAuditService');
const { getSetting } = require('../services/settingService');

const roles = ['rider', 'driver', 'operator', 'hospital', 'admin'];
const checklists = { operator: [['aoc_or_permit', 'AOC or operating permit'], ['insurance', 'Insurance'], ['medical_crew_credentials', 'Medical crew credentials'], ['written_permission', 'Written permission to list']], hospital: [['registration', 'Registration'], ['accreditation', 'Accreditation'], ['written_permission', 'Written permission to list']] };
const reason = (v) => typeof v === 'string' && v.trim().length >= 3 && v.trim().length <= 500 ? v.trim() : '';
const safeUser = (u) => ({ _id: u._id, name: u.name || '', phone: u.phone || '', role: u.role, status: u.suspended ? 'suspended' : 'active', lastLoginAt: u.lastLoginAt || null, createdAt: u.createdAt || null });
const ipFor = (req) => req.ip || req.socket?.remoteAddress || '';
async function organizationFor(user) {
  if (user.role === 'operator') { const op = await AirOperator.findOne({ users: user._id }).select('companyName city').lean(); return op ? `${op.companyName} (${op.city})` : ''; }
  if (user.role === 'hospital') { const account = await HospitalAccount.findOne({ user: user._id }).populate('hospital', 'name city').lean(); return account?.hospital ? `${account.hospital.name} (${account.hospital.city})` : ''; }
  return '';
}
async function linkOrganization(user, orgId) {
  if (!mongoose.isValidObjectId(orgId)) return false;
  if (user.role === 'operator') { const op = await AirOperator.findById(orgId); if (!op) return false; await AirOperator.updateOne({ _id: op._id }, { $addToSet: { users: user._id } }); return true; }
  if (user.role === 'hospital') { if (!await Hospital.exists({ _id: orgId })) return false; await HospitalAccount.updateOne({ user: user._id, hospital: orgId }, { $set: { active: true }, $setOnInsert: { user: user._id, hospital: orgId, roleInOrg: 'admin' } }, { upsert: true }); return true; }
  return true;
}
async function activeAdmins() { return User.countDocuments({ role: 'admin', suspended: { $ne: true } }); }
exports.directory = async (req, res, next) => { try { const [operators, hospitals] = await Promise.all([AirOperator.find().select('companyName city').sort('companyName').lean(), Hospital.find().select('name city').sort('name').lean()]); res.json({ operators, hospitals }); } catch (e) { next(e); } };
exports.users = async (req, res, next) => { try {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1), limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const filter = {}; if (roles.includes(req.query.role)) filter.role = req.query.role;
  if (req.query.status === 'active') filter.suspended = { $ne: true }; else if (req.query.status === 'suspended') filter.suspended = true;
  const terms = ['phone', 'name'].filter((key) => typeof req.query[key] === 'string' && req.query[key].trim()).map((key) => ({ [key]: { $regex: req.query[key].trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }));
  if (terms.length) filter.$or = terms;
  const [rows, total] = await Promise.all([User.find(filter).select('name phone role suspended lastLoginAt createdAt').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), User.countDocuments(filter)]);
  res.json({ users: await Promise.all(rows.map(async (u) => ({ ...safeUser(u), organisation: await organizationFor(u) }))), page, limit, total });
} catch (e) { next(e); } };
exports.createUser = async (req, res, next) => { try {
  const { phone, name, role, organizationId } = req.body || {};
  if (typeof phone !== 'string' || !/^\+?\d{7,15}$/.test(phone.trim()) || typeof name !== 'string' || !name.trim() || name.trim().length > 120 || !roles.includes(role)) return res.status(400).json({ message: 'Enter a valid phone, name and role.' });
  if (['operator', 'hospital'].includes(role) && !mongoose.isValidObjectId(organizationId)) return res.status(400).json({ message: 'Choose an organisation for this role.' });
  if (role === 'operator' && !await AirOperator.exists({ _id: organizationId })) return res.status(400).json({ message: 'Choose a valid organisation.' });
  if (role === 'hospital' && !await Hospital.exists({ _id: organizationId })) return res.status(400).json({ message: 'Choose a valid organisation.' });
  if (await User.exists({ phone: phone.trim() })) return res.status(409).json({ message: 'A user with this phone already exists.' });
  const user = await User.create({ phone: phone.trim(), name: name.trim(), role });
  if (['operator', 'hospital'].includes(role) && !await linkOrganization(user, organizationId)) { await User.deleteOne({ _id: user._id }); return res.status(400).json({ message: 'Choose a valid organisation.' }); }
  await logAdminAction({ actor: req.user, action: 'user.create', targetType: 'user', targetId: user._id, reason: 'Created from Admin Console', after: safeUser(user), ip: ipFor(req) });
  res.status(201).json({ user: { ...safeUser(user), organisation: await organizationFor(user) } });
} catch (e) { next(e); } };
exports.userAction = async (req, res, next) => { try {
  const { action } = req.params, input = req.body || {}, user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ message: 'User not found.' });
  if (!['role', 'suspend', 'reactivate', 'logout'].includes(action)) return res.status(404).json({ message: 'Action not found.' });
  const why = reason(input.reason); if (!why) return res.status(400).json({ message: 'A reason of at least 3 characters is required.' });
  const before = { role: user.role, status: user.suspended ? 'suspended' : 'active', tokenVersion: user.tokenVersion || 0 };
  if (action === 'role') {
    if (!roles.includes(input.role)) return res.status(400).json({ message: 'Choose a valid role.' });
    if (String(user._id) === String(req.user._id) && input.role !== 'admin') return res.status(403).json({ message: 'You cannot demote your own admin account.' });
    if (user.role === 'admin' && input.role !== 'admin' && !user.suspended && await activeAdmins() <= 1) return res.status(409).json({ message: 'The last active admin cannot be demoted.' });
    if (['operator', 'hospital'].includes(input.role) && !mongoose.isValidObjectId(input.organizationId)) return res.status(400).json({ message: 'Choose an organisation for this role.' });
    if (input.role === 'operator' && !await AirOperator.exists({ _id: input.organizationId })) return res.status(400).json({ message: 'Choose a valid organisation.' });
    if (input.role === 'hospital' && !await Hospital.exists({ _id: input.organizationId })) return res.status(400).json({ message: 'Choose a valid organisation.' });
    user.role = input.role; user.tokenVersion = (user.tokenVersion || 0) + 1; await user.save();
    if (before.role === 'operator' && user.role === 'operator' && input.organizationId) await AirOperator.updateMany({ users: user._id, _id: { $ne: input.organizationId } }, { $pull: { users: user._id } });
    if (before.role === 'operator' && user.role !== 'operator') await AirOperator.updateMany({ users: user._id }, { $pull: { users: user._id } });
    if (before.role === 'hospital' && user.role === 'hospital' && input.organizationId) await HospitalAccount.updateMany({ user: user._id, hospital: { $ne: input.organizationId } }, { $set: { active: false } });
    if (before.role === 'hospital' && user.role !== 'hospital') await HospitalAccount.updateMany({ user: user._id }, { $set: { active: false } });
    if (['operator', 'hospital'].includes(user.role) && !await linkOrganization(user, input.organizationId)) return res.status(400).json({ message: 'Choose a valid organisation.' });
  } else if (action === 'suspend') {
    if (String(user._id) === String(req.user._id)) return res.status(403).json({ message: 'You cannot suspend your own admin account.' });
    if (user.role === 'admin' && !user.suspended && await activeAdmins() <= 1) return res.status(409).json({ message: 'The last active admin cannot be suspended.' });
    user.suspended = true; user.tokenVersion = (user.tokenVersion || 0) + 1; await user.save();
  } else if (action === 'reactivate') { user.suspended = false; user.tokenVersion = (user.tokenVersion || 0) + 1; await user.save(); }
  else { user.tokenVersion = (user.tokenVersion || 0) + 1; await user.save(); }
  const after = { role: user.role, status: user.suspended ? 'suspended' : 'active', tokenVersion: user.tokenVersion };
  await logAdminAction({ actor: req.user, action: `user.${action}`, targetType: 'user', targetId: user._id, reason: why, before, after, ip: ipFor(req) });
  res.json({ user: { ...safeUser(user), organisation: await organizationFor(user) } });
} catch (e) { next(e); } };

function checklistFor(type) { return checklists[type].map(([key, label]) => ({ key, label, done: false, evidenceReference: '', expiresAt: null })); }
exports.partners = async (req, res, next) => { try {
  const staleAfterDays = await getSetting('partner.staleAfterDays', 30);
  const filter = {}; if (['operator', 'hospital'].includes(req.query.type)) filter.type = req.query.type; if (['invited', 'in_review', 'verified', 'suspended', 'revalidation_due'].includes(req.query.status)) filter.status = req.query.status;
  const rows = await PartnerOnboarding.find(filter).sort({ updatedAt: -1 }).limit(200).populate('operator', 'companyName city').populate('hospital', 'name city').lean();
  const hospitals = rows.filter((r) => r.hospital).map((r) => r.hospital._id);
  const profiles = await HospitalProfile.find({ hospital: { $in: hospitals } }).select('hospital verificationStatus').lean(); const profileMap = new Map(profiles.map((p) => [String(p.hospital), p.verificationStatus]));
  res.json({ staleAfterDays, partners: rows.map((r) => ({ ...r, dataStale: Number.isFinite(new Date(r.updatedAt).getTime()) && Date.now() - new Date(r.updatedAt).getTime() > Number(staleAfterDays) * 86400000, organizationName: r.operator?.companyName || r.hospital?.name || r.draftName || 'Unnamed draft', city: r.operator?.city || r.hospital?.city || '', profileVerificationStatus: r.hospital ? profileMap.get(String(r.hospital._id)) || 'pending' : null })) });
} catch (e) { next(e); } };
exports.invitePartner = async (req, res, next) => { try {
  const { type, organizationId, draftName, contactPerson, contactPhone, reason: rawReason } = req.body || {}; const why = reason(rawReason);
  if (!['operator', 'hospital'].includes(type) || !why || typeof contactPerson !== 'string' || !contactPerson.trim() || typeof contactPhone !== 'string' || !/^\+?\d{7,15}$/.test(contactPhone.trim())) return res.status(400).json({ message: 'Provide partner type, contact, valid phone and reason.' });
  let org = null; let name = typeof draftName === 'string' ? draftName.trim() : '';
  if (organizationId && mongoose.isValidObjectId(organizationId)) org = type === 'operator' ? await AirOperator.findById(organizationId) : await Hospital.findById(organizationId);
  if (!org && name) {
    if (name.length > 120 || typeof req.body.city !== 'string' || !req.body.city.trim()) return res.status(400).json({ message: 'Draft organisation name and city are required.' });
    if (type === 'operator') org = await AirOperator.create({ companyName: name, city: req.body.city.trim(), contactPhone: contactPhone.trim(), users: [] });
    else {
      const lat = Number(req.body.lat), lng = Number(req.body.lng);
      if (typeof req.body.state !== 'string' || !req.body.state.trim() || typeof req.body.address !== 'string' || !req.body.address.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return res.status(400).json({ message: 'Draft hospital needs city, state, address and valid coordinates.' });
      org = await Hospital.create({ name, city: req.body.city.trim(), state: req.body.state.trim(), address: req.body.address.trim(), lat, lng, phone: contactPhone.trim() });
    }
  }
  if (!org) return res.status(400).json({ message: 'Choose an organisation or enter complete draft organisation details.' });
  const user = await User.findOne({ phone: contactPhone.trim() }) || await User.create({ phone: contactPhone.trim(), name: contactPerson.trim(), role: type });
  if (user.role !== type) return res.status(409).json({ message: 'The contact phone belongs to a different role.' });
  if (type === 'operator') await AirOperator.updateOne({ _id: org._id }, { $addToSet: { users: user._id }, $set: { contactPhone: contactPhone.trim() } });
  else await HospitalAccount.updateOne({ user: user._id, hospital: org._id }, { $setOnInsert: { user: user._id, hospital: org._id, active: true, roleInOrg: 'admin' } }, { upsert: true });
  let onboarding = await PartnerOnboarding.findOne({ type, [type]: org._id });
  if (onboarding) return res.status(409).json({ message: 'This organisation already has an onboarding record.' });
  onboarding = await PartnerOnboarding.create({ type, [type]: org._id, contactPerson: contactPerson.trim(), contactPhone: contactPhone.trim(), status: 'invited', checklist: checklistFor(type), history: [{ action: 'invited', reason: why, by: req.user._id }] });
  await logAdminAction({ actor: req.user, action: 'partner.invite', targetType: 'partnerOnboarding', targetId: onboarding._id, reason: why, after: { type, organization: org._id, contact: contactPhone.trim() }, ip: ipFor(req) });
  res.status(201).json({ partner: onboarding });
} catch (e) { next(e); } };
exports.partnerAction = async (req, res, next) => { try {
  const { action } = req.params, input = req.body || {}, record = await PartnerOnboarding.findById(req.params.id); if (!record) return res.status(404).json({ message: 'Partner onboarding record not found.' });
  const why = reason(input.reason); if (!why) return res.status(400).json({ message: 'A reason of at least 3 characters is required.' });
  const before = { status: record.status, checklist: record.checklist.map((x) => x.toObject ? x.toObject() : x), note: record.note };
  if (action === 'review') record.status = 'in_review';
  else if (action === 'checklist') {
    const item = record.checklist.find((x) => x.key === input.key); if (!item || typeof input.done !== 'boolean' || typeof input.evidenceReference !== 'string' || input.evidenceReference.length > 500) return res.status(400).json({ message: 'Provide a valid checklist item, done flag and evidence reference.' });
    let expiry = null; if (input.expiresAt) { expiry = new Date(input.expiresAt); if (Number.isNaN(expiry.getTime())) return res.status(400).json({ message: 'Enter a valid evidence expiry date.' }); }
    item.done = input.done; item.evidenceReference = input.evidenceReference.trim(); item.expiresAt = expiry;
  } else if (action === 'verify') {
    if (!record.checklist.length || record.checklist.some((item) => !item.done || !item.evidenceReference)) return res.status(409).json({ message: 'Complete every required checklist item with evidence before verification.' });
    record.status = 'verified'; record.verifiedBy = req.user._id; record.verifiedAt = new Date(); const expiries = record.checklist.map((x) => x.expiresAt).filter(Boolean); record.nextRevalidationAt = expiries.length ? new Date(Math.min(...expiries.map((x) => new Date(x).getTime()))) : new Date(Date.now() + 365 * 86400000);
  } else if (action === 'suspend') { record.status = 'suspended'; }
  else if (action === 'reactivate') { record.status = record.checklist.length && record.checklist.every((x) => x.done && x.evidenceReference) ? 'verified' : 'in_review'; }
  else if (action === 'revalidation') { record.status = 'revalidation_due'; record.nextRevalidationAt = new Date(); }
  else if (action === 'note') { if (typeof input.note !== 'string' || !input.note.trim() || input.note.length > 3000) return res.status(400).json({ message: 'Enter a note of at most 3000 characters.' }); record.note = input.note.trim(); }
  else return res.status(404).json({ message: 'Action not found.' });
  record.history.push({ action, reason: why, by: req.user._id, at: new Date() }); await record.save();
  if (['checklist', 'suspend', 'revalidation', 'verify', 'reactivate'].includes(action)) {
    const publicListings = require('../services/publicListingService');
    await publicListings.hideIneligible(record.type, record[record.type], req.user);
    publicListings.invalidate();
  }
  await logAdminAction({ actor: req.user, action: `partner.${action}`, targetType: 'partnerOnboarding', targetId: record._id, reason: why, before, after: { status: record.status, checklist: record.checklist, note: record.note }, ip: ipFor(req) });
  res.json({ partner: record });
} catch (e) { next(e); } };
