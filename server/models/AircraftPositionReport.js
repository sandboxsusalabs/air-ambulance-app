const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  fleet: { type: mongoose.Schema.Types.ObjectId, ref: 'Fleet', required: true, index: true },
  operator: { type: mongoose.Schema.Types.ObjectId, ref: 'AirOperator', required: true, index: true },
  kind: { type: String, enum: ['base', 'current'], required: true },
  airport: { type: mongoose.Schema.Types.ObjectId, ref: 'Airport', default: null },
  lat: { type: Number, min: 6.5, max: 37.6, default: null }, lng: { type: Number, min: 68, max: 97.5, default: null },
  label: { type: String, default: '' }, source: { type: String, enum: ['manual', 'integration'], default: 'manual' },
  reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, at: { type: Date, default: Date.now, index: true },
  validUntil: { type: Date, required: true, index: true }, note: { type: String, default: '', maxlength: 500 },
}, { timestamps: false });
for (const method of ['updateOne','updateMany','findOneAndUpdate','replaceOne','deleteOne','deleteMany','findOneAndDelete']) schema.pre(method, function blockMutation() { throw new Error('Position reports are append-only.'); });
schema.pre('save', function blockExisting() { if (!this.isNew) throw new Error('Position reports are append-only.'); });
module.exports = mongoose.model('AircraftPositionReport', schema);
