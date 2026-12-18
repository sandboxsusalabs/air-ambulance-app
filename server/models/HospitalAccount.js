const mongoose = require('mongoose');

const hospitalAccountSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true, index: true },
  roleInOrg: { type: String, enum: ['admin', 'staff'], required: true, default: 'staff' },
  active: { type: Boolean, default: true, index: true },
  createdAt: { type: Date, default: Date.now },
});
hospitalAccountSchema.index({ user: 1, hospital: 1 }, { unique: true });
module.exports = mongoose.model('HospitalAccount', hospitalAccountSchema);
