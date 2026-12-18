const Referral = require('../models/Referral');
const ReferralAudit = require('../models/ReferralAudit');
const ReferralAlert = require('../models/ReferralAlert');
const Booking = require('../models/Booking');
const Hospital = require('../models/Hospital');
const HospitalAccount = require('../models/HospitalAccount');
const HospitalProfile = require('../models/HospitalProfile');
const Duty = require('../models/Duty');
const AirOperator = require('../models/AirOperator');
const config = require('../config/referrals');
const { isPartnerSuspended } = require('./partnerStatusService');
const { getSetting } = require('./settingService');
const realtime = require('./realtimeService');

function ageBand(age) {
  if (!Number.isFinite(Number(age))) return '';
  const value = Number(age);
  if (value < 18) return '0–17'; if (value < 40) return '18–39'; if (value < 65) return '40–64'; return '65+';
}
function safeCondition(value, patient = {}) {
  let text = String(value || '').trim().slice(0, 500);
  for (const secret of [patient.name, patient.phone]) if (typeof secret === 'string' && secret.trim().length >= 3) text = text.replace(new RegExp(secret.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '[removed]');
  return text.replace(/\+?\d[\d\s().-]{6,}\d/g, '[contact removed]').slice(0, 500);
}
function eventPayload(referral, activity) { return { referralId: String(referral._id), bookingId: String(referral.booking), status: referral.status, activity }; }

async function emitUpdate(referral, activity, alertType, title, body) {
  const [booking, accounts] = await Promise.all([
    Booking.findById(referral.booking).select('rider').lean(),
    HospitalAccount.find({ hospital: referral.hospital, active: true }).select('user').lean(),
  ]);
  const users = [...new Set([...(accounts || []).map((row) => String(row.user)), ...(booking?.rider ? [String(booking.rider)] : [])])];
  const alertRows = alertType ? await ReferralAlert.insertMany(users.map((recipient) => ({ recipient, referral: referral._id, type: alertType, title, body }))) : [];
  const payload = eventPayload(referral, activity);
  for (const userId of users) realtime.emitToUser(userId, 'referral:updated', payload);
  for (const account of accounts || []) {
    const row = alertRows.find((alert) => String(alert.recipient) === String(account.user));
    if (row) realtime.emitToUser(account.user, 'hospital:alert', { _id: row._id, title, body, referralId: String(referral._id) });
  }
  realtime.emitToAdmins('referral:updated', payload);
}

async function createForBooking(bookingId, { quoteId = null } = {}) {
  const booking = await Booking.findById(bookingId).lean();
  const hospitalId = booking?.hospital;
  if (!hospitalId || !await HospitalAccount.exists({ hospital: hospitalId, active: true })) return null;
  try { if (await isPartnerSuspended('hospital', hospitalId)) return null; } catch (error) { console.warn('Partner suspension check skipped:', error.message); }
  const hospital = await Hospital.findById(hospitalId).select('_id speciality').lean();
  if (!hospital) return null;
  const profile = await HospitalProfile.findOne({ hospital: hospitalId }).select('specialties').lean();
  const existed = await Referral.exists({ booking: booking._id });
  const account = await HospitalAccount.findOne({ hospital: hospitalId, active: true }).select('_id').lean();
  const stages = Array.isArray(booking.journeyStages) ? booking.journeyStages : [];
  const minutes = stages.reduce((sum, stage) => sum + (Number(stage?.time) || 0), 0);
  const start = booking.type === 'scheduled' ? booking.scheduledFor || booking.patient?.pickupTime : new Date();
  const eta = start && Number.isFinite(new Date(start).getTime()) ? new Date(new Date(start).getTime() + minutes * 60_000) : null;
  const now = new Date();
  const targetSetting = await getSetting('referral.responseTargetMinutes', config.responseTargetMinutes);
  const target = Math.max(1, Math.min(120, Number(targetSetting) || config.responseTargetMinutes));
  const referral = await Referral.findOneAndUpdate({ booking: booking._id }, {
    $setOnInsert: {
      booking: booking._id, quote: quoteId, hospital: hospitalId, status: 'sent',
      patientSummary: { ageBand: ageBand(booking.patient?.age), sex: safeCondition(booking.patient?.gender, booking.patient), conditionSummary: safeCondition(booking.patient?.condition, booking.patient), urgency: booking.patient?.emergencyLevel || 'stable', requiredSpecialty: hospital.speciality || profile?.specialties?.[0] || '', etaToHospital: eta, missionType: booking.missionType || '', ...(booking.missionType === 'hospital_to_hospital' ? { referringHospital: booking.missionDetails?.referringHospital || '', referringDoctor: booking.missionDetails?.referringDoctor || '' } : {}) },
      responseTargetMinutes: target, responseDueAt: new Date(now.getTime() + target * 60_000), timeline: [{ status: 'sent', at: now, by: booking.rider || null }],
    },
  }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true });
  if (!existed && referral.timeline?.length === 1 && referral.timeline[0]?.status === 'sent') {
    const existingAudit = await ReferralAudit.exists({ referral: referral._id, action: 'created' });
    if (!existingAudit) {
      await ReferralAudit.create({ referral: referral._id, actor: booking.rider || null, action: 'created' });
      await emitUpdate(referral, 'created', 'new_referral', 'New hospital referral', `A new referral is waiting for ${account ? 'your' : 'the'} response.`);
    }
  }
  return referral;
}

async function audit(referral, actor, action, details = {}) { return ReferralAudit.create({ referral: referral._id, actor: actor?._id || actor || null, action, details }); }
async function alertHospital(referral, type, title, body) {
  const accounts = await HospitalAccount.find({ hospital: referral.hospital, active: true }).select('user').lean();
  const rows = await ReferralAlert.insertMany(accounts.map((account) => ({ recipient: account.user, referral: referral._id, type, title, body })));
  for (const row of rows) realtime.emitToUser(row.recipient, 'hospital:alert', { _id: row._id, title, body, referralId: String(referral._id) });
}

async function expireDue(now = new Date()) {
  const due = await Referral.find({ status: 'sent', responseDueAt: { $lte: now } }).limit(100);
  for (const referral of due) {
    const before = referral.status;
    const changed = await Referral.findOneAndUpdate({ _id: referral._id, status: before, responseDueAt: { $lte: now } }, { $set: { status: 'expired', respondedAt: now }, $push: { timeline: { status: 'expired', at: now, by: null } } }, { returnDocument: 'after' });
    if (!changed) continue;
    await audit(changed, null, 'status_changed', { from: before, to: 'expired', reason: 'response_target_elapsed' });
    await emitUpdate(changed, 'expired', 'status', 'Hospital response overdue', 'The response target passed. Your mission will continue.');
  }
  return due.length;
}

async function detailFor(referral, { includeDuties = false } = {}) {
  const booking = await Booking.findById(referral.booking).select('reference overallStatus status type scheduledFor createdAt').lean();
  const profile = await HospitalProfile.findOne({ hospital: referral.hospital }).select('verificationStatus').lean();
  let duties = [];
  if (includeDuties) duties = await Duty.find({ booking: referral.booking }).sort({ legIndex: 1 }).select('_id legIndex type status pickup drop durationMin timeline').lean();
  return { booking, hospitalProfileStatus: profile?.verificationStatus || 'pending', duties };
}

async function hospitalAccount(user) { return HospitalAccount.findOne({ user: user._id, active: true }).select('hospital roleInOrg').lean(); }
async function canAccessOperations(referral, user) {
  if (user.role === 'admin') return true;
  if (user.role !== 'operator') return false;
  const operator = await AirOperator.findOne({ users: user._id }).select('_id').lean();
  return Boolean(operator && await Duty.exists({ booking: referral.booking, 'assignedTo.kind': 'operator', 'assignedTo.ref': operator._id }));
}

module.exports = { createForBooking, emitUpdate, eventPayload, audit, alertHospital, expireDue, detailFor, hospitalAccount, canAccessOperations, ageBand, safeCondition, config };
