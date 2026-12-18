const mongoose = require('mongoose');

const schema = new mongoose.Schema({ referral: { type: mongoose.Schema.Types.ObjectId, ref: 'Referral', required: true, index: true }, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, action: { type: String, enum: ['created', 'status_changed', 'patient_details_revealed', 'patient_details_viewed', 'message_added', 'handover_viewed', 'handover_added', 'handover_acknowledged', 'nudged'], required: true }, at: { type: Date, default: Date.now, index: true }, details: { type: mongoose.Schema.Types.Mixed, default: {} } }, { timestamps: false });
schema.pre('findOneAndUpdate', function immutableAudit() { throw new Error('Referral audit log is read only.'); });
schema.pre('updateOne', function immutableAudit() { throw new Error('Referral audit log is read only.'); });
schema.pre('updateMany', function immutableAudit() { throw new Error('Referral audit log is read only.'); });
module.exports = mongoose.models.ReferralAudit || mongoose.model('ReferralAudit', schema);
