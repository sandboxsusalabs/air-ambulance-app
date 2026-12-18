const mongoose = require('mongoose');
const point = { name: String, lat: Number, lng: Number, note: { type: String, trim: true, maxlength: 500 } };
const schema = new mongoose.Schema({
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true }, legIndex: { type: Number, enum: [1, 2, 3], required: true },
  type: { type: String, enum: ['ground', 'air'], required: true }, pickup: point, drop: point,
  distanceKm: Number, durationMin: Number, fare: Number,
  patientInfo: { name: String, age: Number, condition: String, emergencyLevel: String, attendants: Number },
  status: { type: String, enum: ['pending', 'offered', 'accepted', 'en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'in_transit', 'completed', 'cancelled', 'unassigned'], default: 'pending', index: true },
  assignedTo: { kind: { type: String, enum: ['driver', 'operator'] }, ref: { type: mongoose.Schema.Types.ObjectId, ref: function assignedModel() { return this.kind === 'driver' ? 'Driver' : 'AirOperator'; } } },
  aircraft: { type: mongoose.Schema.Types.ObjectId, ref: 'Fleet' }, pilot: { name: String, licenseNo: String },
  offers: [{ to: mongoose.Schema.Types.ObjectId, kind: { type: String, enum: ['driver', 'operator'] }, aircraft: { type: mongoose.Schema.Types.ObjectId, ref: 'Fleet' }, forcedDemo: { type: Boolean, default: false }, offeredAt: Date, expiresAt: Date, outcome: { type: String, enum: ['pending', 'accepted', 'declined', 'missed', 'cancelled'] } }],
  dispatchLockUntil: { type: Date, index: true },
  retryAt: { type: Date },
  timeline: [{ status: String, at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' } }],
}, { timestamps: true });
module.exports = mongoose.model('Duty', schema);
