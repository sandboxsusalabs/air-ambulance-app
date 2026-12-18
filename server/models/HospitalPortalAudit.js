const mongoose = require('mongoose');

const hospitalPortalAuditSchema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, required: true, enum: ['account_created', 'account_suspended', 'account_reactivated', 'profile_verified'] },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: { createdAt: true, updatedAt: false } });

module.exports = mongoose.model('HospitalPortalAudit', hospitalPortalAuditSchema);
