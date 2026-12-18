const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true, select: false }, tokenPrefix: { type: String, required: true },
  label: { type: String, trim: true, maxlength: 80 }, scope: { type: String, enum: ['status_eta', 'status_eta_map'], default: 'status_eta_map' },
  showHospitalName: { type: Boolean, default: true }, expiresAt: { type: Date, required: true, index: true }, revokedAt: Date, revokedBy: mongoose.Schema.Types.ObjectId,
  accessCount: { type: Number, default: 0 }, lastAccessedAt: Date,
}, { timestamps: true });
module.exports = mongoose.model('TrackingLink', schema);
