const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  action: { type: String, required: true, trim: true },
  targetType: { type: String, required: true, trim: true },
  targetId: { type: String, required: true, trim: true },
  reason: { type: String, required: true, trim: true },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after: { type: mongoose.Schema.Types.Mixed, default: null },
  ip: { type: String, default: '' },
  at: { type: Date, default: Date.now, immutable: true, index: true },
}, { versionKey: false });

module.exports = mongoose.model('AdminAuditEvent', schema);
