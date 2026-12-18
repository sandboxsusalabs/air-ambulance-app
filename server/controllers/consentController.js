const mongoose = require('mongoose');
const PrivacyNotice = require('../models/PrivacyNotice');
const ConsentRecord = require('../models/ConsentRecord');
const ConsentReview = require('../models/ConsentReview');
const Booking = require('../models/Booking');
const { logAdminAction } = require('../services/adminAuditService');
const consentService = require('../services/consentService');

exports.activeNotices = async (_req, res, next) => { try { const notices = await PrivacyNotice.find({ active: true, language: 'en' }).sort({ type: 1 }).select('type version effectiveFrom language title body purposes createdAt').lean(); res.json({ notices }); } catch (e) { next(e); } };
exports.createNoticeVersion = async (req, res, next) => { try {
  const { type, title, body, purposes = [], language = 'en', effectiveFrom } = req.body || {};
  if (!consentService.types.includes(type) || typeof title !== 'string' || !title.trim() || title.length > 160 || typeof body !== 'string' || !body.trim() || body.length > 12000 || !Array.isArray(purposes) || purposes.length > 20 || purposes.some((x) => typeof x !== 'string' || x.length > 300) || language !== 'en') return res.status(400).json({ message: 'Provide a valid English notice type, title, body and purposes.' });
  const date = effectiveFrom ? new Date(effectiveFrom) : new Date(); if (!Number.isFinite(date.getTime())) return res.status(400).json({ message: 'effectiveFrom must be a valid date.' });
  const previous = await PrivacyNotice.findOne({ type, language }).sort({ version: -1 }).select('version').lean();
  await PrivacyNotice.updateMany({ type, language, active: true }, { $set: { active: false } });
  const notice = await PrivacyNotice.create({ type, version: (previous?.version || 0) + 1, effectiveFrom: date, language, title: title.trim(), body: body.trim(), purposes: purposes.map((x) => x.trim()), active: true, createdBy: req.user._id });
  await logAdminAction({ actor: req.user, action: 'privacy_notice.version_created', targetType: 'privacyNotice', targetId: `${type}:${notice.version}`, reason: 'Published a new immutable notice version.', after: { type, version: notice.version, effectiveFrom: date }, ip: req.ip }); res.status(201).json({ notice });
} catch (e) { next(e); } };
exports.myRecords = async (req, res, next) => { try { res.json({ records: await consentService.riderRecords(req.user._id) }); } catch (e) { next(e); } };
exports.bookingRecord = async (req, res, next) => { try {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid booking id.' });
  const booking = await Booking.findOne({ _id: req.params.id, rider: req.user._id }).select('_id').lean(); if (!booking) return res.status(404).json({ message: 'Booking not found.' });
  res.json({ consent: await consentService.riderBookingConsent(req.user._id, booking._id) });
} catch (e) { next(e); } };
exports.adminList = async (req, res, next) => { try { res.json({ records: await consentService.adminRecords({ emergencyOnly: req.query.emergency === 'true' }) }); } catch (e) { next(e); } };
exports.verifyChain = async (_req, res, next) => { try { res.json(await consentService.verifyChain()); } catch (e) { next(e); } };
exports.markReviewed = async (req, res, next) => { try {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid consent record id.' });
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : ''; if (note.length < 3 || note.length > 1000) return res.status(400).json({ message: 'Review note must be between 3 and 1000 characters.' });
  const record = await ConsentRecord.findById(req.params.id).select('_id basis bookingRef quoteRef').lean(); if (!record) return res.status(404).json({ message: 'Consent record not found.' });
  const review = await ConsentReview.create({ consent: record._id, actor: req.user._id, note });
  await logAdminAction({ actor: req.user, action: 'consent.reviewed', targetType: 'consentRecord', targetId: record._id, reason: note, after: { reviewId: review._id, basis: record.basis }, ip: req.ip }); res.status(201).json({ review });
} catch (e) { next(e); } };
