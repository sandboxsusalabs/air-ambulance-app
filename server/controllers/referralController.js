const mongoose = require('mongoose');
const Referral = require('../models/Referral');
const ReferralAlert = require('../models/ReferralAlert');
const ReferralAudit = require('../models/ReferralAudit');
const Booking = require('../models/Booking');
const HospitalAccount = require('../models/HospitalAccount');
const AirOperator = require('../models/AirOperator');
const User = require('../models/User');
const service = require('../services/referralService');
const config = require('../config/referrals');

const statusLabel = { sent: 'Pending hospital response', more_info_requested: 'Hospital requested more information', accepted: 'Hospital accepted the referral', declined: 'Hospital declined the referral', expired: 'Hospital response is overdue', cancelled: 'Referral cancelled' };
function badId(value) { return !mongoose.isValidObjectId(value); }
function fail(res, status, message) { return res.status(status).json({ message }); }
async function hospitalOwned(referral, user) { const account = await service.hospitalAccount(user); return Boolean(account && String(account.hospital) === String(referral.hospital)); }
async function notifyStatus(referral, actor, from, body) {
  await service.audit(referral, actor, 'status_changed', { from, to: referral.status });
  await service.emitUpdate(referral, 'status', 'status', 'Hospital referral updated', body || statusLabel[referral.status]);
}

exports.hospitalInbox = async (req, res, next) => {
  try {
    const account = await service.hospitalAccount(req.user); if (!account) return fail(res, 403, 'No active hospital account is linked to this user.');
    await service.expireDue();
    const referrals = await Referral.find({ hospital: account.hospital }).sort({ createdAt: -1 }).limit(100).populate('respondedBy', 'name role').lean();
    const rows = await Promise.all(referrals.map(async (referral) => ({ ...referral, ...(await service.detailFor(referral)) })));
    return res.json({ referrals: rows, responseTargetMinutes: config.responseTargetMinutes });
  } catch (error) { return next(error); }
};

exports.hospitalDetail = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid referral id.');
    const referral = await Referral.findById(req.params.id).populate('respondedBy', 'name role').populate('messages.from', 'name role');
    if (!referral || !await hospitalOwned(referral, req.user)) return fail(res, 404, 'Referral not found.');
    await service.audit(referral, req.user, 'patient_details_viewed', { status: referral.status });
    const detail = await service.detailFor(referral, { includeDuties: referral.status === 'accepted' });
    return res.json({ referral: { ...referral.toObject(), ...detail } });
  } catch (error) { return next(error); }
};

exports.hospitalUpdates = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid referral id.');
    const referral = await Referral.findById(req.params.id).select('hospital status responseReason respondedAt responseDueAt responseTargetMinutes messages timeline acceptedPatientDetails.revealedAt').populate('messages.from', 'name role').lean();
    if (!referral || !await hospitalOwned(referral, req.user)) return fail(res, 404, 'Referral not found.');
    return res.json({ referral });
  } catch (error) { return next(error); }
};

exports.respond = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid referral id.');
    const { action, reason, note } = req.body || {};
    if (!['accept', 'decline', 'more_info'].includes(action)) return fail(res, 400, 'Choose accept, decline, or request more information.');
    if (action === 'decline' && !config.allowedDeclineReasons.includes(reason)) return fail(res, 400, 'Choose a decline reason from the list.');
    if (action === 'more_info' && (typeof note !== 'string' || !note.trim() || note.trim().length > 2000)) return fail(res, 400, 'Enter a question of up to 2000 characters.');
    if (note !== undefined && (typeof note !== 'string' || note.length > 2000)) return fail(res, 400, 'Note must be 2000 characters or fewer.');
    const referral = await Referral.findById(req.params.id);
    if (!referral || !await hospitalOwned(referral, req.user)) return fail(res, 404, 'Referral not found.');
    if (!['sent', 'more_info_requested'].includes(referral.status)) return fail(res, 409, 'This referral has already been answered or expired.');
    if (referral.responseDueAt <= new Date()) { await service.expireDue(); return fail(res, 409, 'The response target has elapsed. This referral is expired.'); }
    const patient = (await Booking.findById(referral.booking).select('patient.name patient.phone').lean())?.patient;
    const safeNote = note?.trim() ? service.safeCondition(note.trim(), patient) : '';
    const from = referral.status; const now = new Date();
    const status = action === 'accept' ? 'accepted' : action === 'decline' ? 'declined' : 'more_info_requested';
    referral.status = status; referral.respondedBy = req.user._id; referral.respondedAt = now;
    referral.responseReason = action === 'decline' ? `${reason}${safeNote ? `: ${safeNote}` : ''}` : action === 'more_info' ? safeNote : '';
    if (action === 'accept') {
      referral.acceptedPatientDetails = { patientName: patient?.name || '', attendantContact: patient?.phone || '', revealedAt: now };
    }
    if (action === 'more_info') referral.messages.push({ from: req.user._id, text: safeNote, at: now });
    referral.timeline.push({ status, at: now, by: req.user._id }); await referral.save();
    await notifyStatus(referral, req.user, from, statusLabel[status]);
    if (action === 'accept') await service.audit(referral, req.user, 'patient_details_revealed', { fields: ['patientName', 'attendantContact'] });
    await service.emitUpdate(referral, 'response', null, '', '');
    return res.json({ referral: { _id: referral._id, status, responseReason: referral.responseReason, respondedAt: referral.respondedAt, responseTargetMinutes: referral.responseTargetMinutes, responseDueAt: referral.responseDueAt, ...(action === 'accept' ? { acceptedPatientDetails: referral.acceptedPatientDetails } : {}) }, note: action === 'accept' ? "Clinical acceptance remains the hospital's responsibility." : undefined });
  } catch (error) { return next(error); }
};

exports.incoming = async (req, res, next) => {
  try {
    const account = await service.hospitalAccount(req.user); if (!account) return fail(res, 403, 'No active hospital account is linked to this user.');
    const referrals = await Referral.find({ hospital: account.hospital, status: 'accepted' }).sort({ respondedAt: -1 }).limit(100).lean();
    return res.json({ patients: await Promise.all(referrals.map(async (referral) => ({ ...referral, ...(await service.detailFor(referral, { includeDuties: true })) }))) });
  } catch (error) { return next(error); }
};

exports.riderStatus = async (req, res, next) => {
  try {
    if (badId(req.params.bookingId)) return fail(res, 400, 'Invalid booking id.');
    const booking = await Booking.findOne({ _id: req.params.bookingId, rider: req.user._id }).select('_id').lean();
    if (!booking) return fail(res, 404, 'Booking not found.');
    await service.expireDue();
    const referral = await Referral.findOne({ booking: booking._id }).select('_id status responseReason respondedAt responseDueAt responseTargetMinutes createdAt updatedAt').lean();
    return res.json({ referral: referral ? { id: String(referral._id), status: referral.status, label: statusLabel[referral.status] || 'Hospital confirmation pending', responseReason: referral.responseReason || '', respondedAt: referral.respondedAt, responseDueAt: referral.responseDueAt, responseTargetMinutes: referral.responseTargetMinutes, createdAt: referral.createdAt } : null });
  } catch (error) { return next(error); }
};

exports.adminList = async (_req, res, next) => {
  try {
    await service.expireDue();
    const referrals = await Referral.find().sort({ createdAt: -1 }).limit(300).populate('hospital', 'name city').populate('respondedBy', 'name role').populate('booking', 'reference overallStatus status createdAt').lean();
    return res.json({ referrals, responseTargetMinutes: config.responseTargetMinutes });
  } catch (error) { return next(error); }
};

exports.adminAudit = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid referral id.');
    if (!await Referral.exists({ _id: req.params.id })) return fail(res, 404, 'Referral not found.');
    return res.json({ audit: await ReferralAudit.find({ referral: req.params.id }).sort({ at: 1 }).populate('actor', 'name role').lean() });
  } catch (error) { return next(error); }
};

exports.nudge = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid referral id.');
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    if (!note || note.length > 500) return fail(res, 400, 'Add a nudge note of up to 500 characters.');
    const referral = await Referral.findById(req.params.id);
    if (!referral) return fail(res, 404, 'Referral not found.');
    const patient = (await Booking.findById(referral.booking).select('patient.name patient.phone').lean())?.patient;
    const safeNote = service.safeCondition(note, patient);
    referral.messages.push({ from: req.user._id, text: `Admin nudge: ${safeNote}`, at: new Date() }); await referral.save();
    await service.audit(referral, req.user, 'nudged', { note: safeNote });
    await service.audit(referral, req.user, 'message_added', { from: 'admin' });
    await service.alertHospital(referral, 'nudge', 'Hospital referral reminder', safeNote);
    await service.emitUpdate(referral, 'message', null, '', '');
    return res.json({ ok: true });
  } catch (error) { return next(error); }
};

exports.addMessage = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid referral id.');
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 2000) return fail(res, 400, 'Message is required (up to 2000 characters).');
    const referral = await Referral.findById(req.params.id); if (!referral) return fail(res, 404, 'Referral not found.');
    let allowed = false;
    if (req.user.role === 'hospital') allowed = await hospitalOwned(referral, req.user);
    else if (req.user.role === 'rider') allowed = Boolean(await Booking.exists({ _id: referral.booking, rider: req.user._id }));
    else allowed = await service.canAccessOperations(referral, req.user);
    if (!allowed) return fail(res, 404, 'Referral not found.');
    const booking = await Booking.findById(referral.booking).select('patient.name patient.phone').lean();
    const safeText = service.safeCondition(text, booking?.patient);
    const from = referral.status;
    referral.messages.push({ from: req.user._id, text: safeText, at: new Date() });
    if (req.user.role !== 'hospital' && referral.status === 'more_info_requested') {
      referral.status = 'sent'; referral.respondedAt = null; referral.respondedBy = null; referral.responseDueAt = new Date(Date.now() + referral.responseTargetMinutes * 60_000);
      referral.timeline.push({ status: 'sent', at: new Date(), by: req.user._id });
    }
    await referral.save();
    await service.audit(referral, req.user, 'message_added', { from: req.user.role });
    if (from !== referral.status) await service.audit(referral, req.user, 'status_changed', { from, to: referral.status });
    if (req.user.role !== 'hospital') await service.alertHospital(referral, 'message', 'New referral message', safeText.slice(0, 250));
    await service.emitUpdate(referral, 'message', null, '', '');
    return res.status(201).json({ message: referral.messages.at(-1) });
  } catch (error) { return next(error); }
};

exports.getHandover = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid referral id.');
    const referral = await Referral.findById(req.params.id); if (!referral) return fail(res, 404, 'Referral not found.');
    const hospital = req.user.role === 'hospital' && referral.status === 'accepted' && await hospitalOwned(referral, req.user);
    const ops = await service.canAccessOperations(referral, req.user);
    if (!hospital && !ops) return fail(res, 404, 'Handover not found.');
    referral.handover.accessLog.push({ actor: req.user._id, action: 'viewed', at: new Date() }); await referral.save();
    await service.audit(referral, req.user, 'handover_viewed');
    const handover = referral.handover.toObject();
    const actors = await User.find({ _id: { $in: handover.accessLog.map((entry) => entry.actor) } }).select('name role').lean();
    const actorById = new Map(actors.map((actor) => [String(actor._id), actor]));
    handover.accessLog = handover.accessLog.map((entry) => ({ ...entry, actor: actorById.get(String(entry.actor)) || null }));
    handover.acknowledgedBy = actorById.get(String(handover.acknowledgedBy || '')) || null;
    return res.json({ handover });
  } catch (error) { return next(error); }
};

exports.addHandover = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid referral id.');
    const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim() : '';
    if (!summary || summary.length > 4000) return fail(res, 400, 'Handover summary is required (up to 4000 characters).');
    const referral = await Referral.findById(req.params.id); if (!referral) return fail(res, 404, 'Referral not found.');
    if (!(await service.canAccessOperations(referral, req.user))) return fail(res, 404, 'Referral not found.');
    const booking = await Booking.findById(referral.booking).select('patient.name patient.phone').lean();
    referral.handover.summary = service.safeCondition(summary, booking?.patient); referral.handover.acknowledgedAt = null; referral.handover.acknowledgedBy = null;
    referral.handover.accessLog.push({ actor: req.user._id, action: 'added', at: new Date() }); await referral.save();
    await service.audit(referral, req.user, 'handover_added'); await service.alertHospital(referral, 'message', 'New secure handover note', 'Operations added a handover summary.');
    await service.emitUpdate(referral, 'handover', null, '', '');
    return res.json({ handover: referral.handover });
  } catch (error) { return next(error); }
};

exports.acknowledgeHandover = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid referral id.');
    const referral = await Referral.findById(req.params.id); if (!referral || referral.status !== 'accepted' || !await hospitalOwned(referral, req.user)) return fail(res, 404, 'Handover not found.');
    const now = new Date(); referral.handover.acknowledgedAt = now; referral.handover.acknowledgedBy = req.user._id; referral.handover.accessLog.push({ actor: req.user._id, action: 'acknowledged', at: now }); await referral.save();
    await service.audit(referral, req.user, 'handover_acknowledged');
    return res.json({ handover: referral.handover });
  } catch (error) { return next(error); }
};

exports.cancelByAdmin = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid referral id.');
    const referral = await Referral.findById(req.params.id); if (!referral) return fail(res, 404, 'Referral not found.');
    if (!['cancelled', 'accepted', 'declined', 'expired'].includes(referral.status)) {
      const from = referral.status; referral.status = 'cancelled'; referral.respondedBy = req.user._id; referral.respondedAt = new Date(); referral.timeline.push({ status: 'cancelled', at: referral.respondedAt, by: req.user._id }); await referral.save(); await notifyStatus(referral, req.user, from, 'The referral was cancelled by an administrator.');
    }
    return res.json({ status: referral.status });
  } catch (error) { return next(error); }
};

exports.readAlert = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid alert id.');
    const alert = await ReferralAlert.findOneAndUpdate({ _id: req.params.id, recipient: req.user._id }, { $set: { readAt: new Date() } }, { returnDocument: 'after' });
    if (!alert) return fail(res, 404, 'Alert not found.');
    return res.json({ ok: true });
  } catch (error) { return next(error); }
};

exports.hospitalAlerts = async (req, res, next) => {
  try {
    const account = await service.hospitalAccount(req.user); if (!account) return fail(res, 403, 'No active hospital account is linked to this user.');
    const alerts = await ReferralAlert.find({ recipient: req.user._id, readAt: null, referral: { $in: await Referral.find({ hospital: account.hospital }).distinct('_id') } }).sort({ createdAt: -1 }).limit(20).lean();
    return res.json({ alerts });
  } catch (error) { return next(error); }
};
