const mongoose = require('mongoose');
const checklistItem = new mongoose.Schema({
  key: { type: String, required: true }, label: { type: String, required: true }, done: { type: Boolean, default: false },
  evidenceReference: { type: String, default: '' }, expiresAt: { type: Date, default: null },
}, { _id: false });
const historyItem = new mongoose.Schema({ action: String, reason: String, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: { type: Date, default: Date.now } }, { _id: false });
const schema = new mongoose.Schema({
  type: { type: String, enum: ['operator', 'hospital'], required: true, index: true },
  operator: { type: mongoose.Schema.Types.ObjectId, ref: 'AirOperator', default: null },
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', default: null },
  draftName: { type: String, trim: true, default: '' }, contactPerson: { type: String, trim: true, default: '' }, contactPhone: { type: String, trim: true, default: '' },
  status: { type: String, enum: ['invited', 'in_review', 'verified', 'suspended', 'revalidation_due'], default: 'invited', index: true },
  checklist: { type: [checklistItem], default: [] }, note: { type: String, default: '' },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, verifiedAt: { type: Date, default: null },
  nextRevalidationAt: { type: Date, default: null, index: true }, history: { type: [historyItem], default: [] },
}, { timestamps: true });
schema.index({ type: 1, operator: 1 }, { unique: true, partialFilterExpression: { operator: { $type: 'objectId' } } });
schema.index({ type: 1, hospital: 1 }, { unique: true, partialFilterExpression: { hospital: { $type: 'objectId' } } });
module.exports = mongoose.model('PartnerOnboarding', schema);
