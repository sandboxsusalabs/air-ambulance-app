const mongoose = require('mongoose');
const schema = new mongoose.Schema({ recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true }, referral: { type: mongoose.Schema.Types.ObjectId, ref: 'Referral', required: true, index: true }, type: { type: String, enum: ['new_referral', 'message', 'nudge', 'status'], required: true }, title: { type: String, required: true, maxlength: 120 }, body: { type: String, required: true, maxlength: 300 }, createdAt: { type: Date, default: Date.now }, readAt: { type: Date, default: null } }, { versionKey: false });
schema.index({ recipient: 1, readAt: 1, createdAt: -1 });
module.exports = mongoose.models.ReferralAlert || mongoose.model('ReferralAlert', schema);
