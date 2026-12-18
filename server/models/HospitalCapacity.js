const mongoose = require('mongoose');

const hospitalCapacitySchema = new mongoose.Schema({
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true, index: true },
  generalBeds: { type: Number, min: 0, required: true },
  icuBeds: { type: Number, min: 0, required: true },
  ventilatorBeds: { type: Number, min: 0, required: true },
  specialties: { type: Map, of: Boolean, default: {} },
  notes: { type: String, trim: true, maxlength: 1000, default: '' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  updatedAt: { type: Date, default: Date.now },
  validUntil: { type: Date, required: true, index: true },
}, { timestamps: false });
hospitalCapacitySchema.index({ hospital: 1, updatedAt: -1 });
module.exports = mongoose.model('HospitalCapacity', hospitalCapacitySchema);
