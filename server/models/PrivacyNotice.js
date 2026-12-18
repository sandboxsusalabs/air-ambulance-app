const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  type: { type: String, enum: ['privacy', 'terms', 'disclaimer'], required: true, index: true },
  version: { type: Number, required: true, min: 1 }, effectiveFrom: { type: Date, default: null, index: true },
  language: { type: String, required: true, default: 'en' }, title: { type: String, required: true, maxlength: 160 },
  body: { type: String, required: true, maxlength: 12000 }, purposes: { type: [String], default: [] },
  active: { type: Boolean, default: false, index: true }, createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });
schema.index({ type: 1, version: 1, language: 1 }, { unique: true });
schema.index({ type: 1, language: 1, active: 1 }, { unique: true, partialFilterExpression: { active: true } });
module.exports = mongoose.models.PrivacyNotice || mongoose.model('PrivacyNotice', schema);
