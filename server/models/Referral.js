const mongoose = require('mongoose');
const config = require('../config/referrals');

const messageSchema = new mongoose.Schema({ from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, text: { type: String, required: true, trim: true, maxlength: 2000 }, at: { type: Date, default: Date.now } }, { _id: true });
const timelineSchema = new mongoose.Schema({ status: { type: String, enum: ['sent', 'more_info_requested', 'accepted', 'declined', 'expired', 'cancelled'], required: true }, at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null } }, { _id: false });

const referralSchema = new mongoose.Schema({
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, unique: true, index: true },
  quote: { type: mongoose.Schema.Types.ObjectId, ref: 'Quote', default: null, index: true },
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true, index: true },
  status: { type: String, enum: ['sent', 'more_info_requested', 'accepted', 'declined', 'expired', 'cancelled'], default: 'sent', index: true },
  patientSummary: { ageBand: { type: String, default: '' }, sex: { type: String, default: '' }, conditionSummary: { type: String, default: '' }, urgency: { type: String, enum: ['critical', 'urgent', 'stable'], required: true }, requiredSpecialty: { type: String, default: '' }, etaToHospital: { type: Date, default: null }, missionType: { type: String, default: '' }, referringHospital: { type: String, default: '' }, referringDoctor: { type: String, default: '' } },
  responseReason: { type: String, default: '' }, respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, respondedAt: { type: Date, default: null },
  messages: { type: [messageSchema], default: [] }, timeline: { type: [timelineSchema], default: [] },
  responseTargetMinutes: { type: Number, required: true, default: config.responseTargetMinutes, min: 1, max: 120 }, responseDueAt: { type: Date, required: true, index: true },
  acceptedPatientDetails: { patientName: { type: String, default: '' }, attendantContact: { type: String, default: '' }, revealedAt: { type: Date, default: null } },
  handover: { summary: { type: String, default: '', maxlength: 4000 }, acknowledgedAt: { type: Date, default: null }, acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, accessLog: [{ actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, action: { type: String, enum: ['viewed', 'acknowledged', 'added'], required: true }, at: { type: Date, default: Date.now } }] },
}, { timestamps: true });

module.exports = mongoose.models.Referral || mongoose.model('Referral', referralSchema);
