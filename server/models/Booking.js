const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const journeyStageSchema = new mongoose.Schema({
  type: { type: String, enum: ['ground-pickup', 'air-transfer', 'ground-hospital', 'ground-transfer'], required: true },
  origin: { type: String, required: true },
  destination: { type: String, required: true },
  distance: { type: Number, required: true, min: 0 },
  time: { type: Number, required: true, min: 0 },
  cost: { type: Number, required: true, min: 0 },
}, { _id: false });

const bookingSchema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true, default: () => `AC-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}` },
  rider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  missionType: { type: String, trim: true, maxlength: 60 },
  missionDetails: { type: mongoose.Schema.Types.Mixed, default: undefined },
  needsOpsReview: { type: Boolean, default: false },
  duties: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Duty' }],
  overallStatus: { type: String, enum: ['scheduled', 'searching', 'driver assigned', 'picked up', 'in flight', 'arrived', 'completed', 'cancelled'], default: 'searching' },
  type: { type: String, enum: ['instant', 'scheduled'], default: 'instant', index: true },
  scheduledFor: { type: Date, index: true },
  scheduleDispatchLockUntil: { type: Date, index: true },
  cancellationReason: { type: String, trim: true, maxlength: 500 },
  originalFleetId: { type: mongoose.Schema.Types.ObjectId, ref: 'Fleet' },
  aircraftChanged: { type: Boolean, default: false },
  patient: {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    age: { type: Number, min: 0, max: 120 },
    gender: { type: String, trim: true, maxlength: 40 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    condition: { type: String, required: true, trim: true, maxlength: 500 },
    attendants: { type: Number, required: true, min: 1, max: 8, default: 1 },
    pickupTime: { type: Date, required: true },
    emergencyLevel: { type: String, enum: ['critical', 'urgent', 'stable'], required: true },
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
    pickupAddress: { type: String, trim: true, maxlength: 300 },
    pickupNote: { type: String, trim: true, maxlength: 500 },
  },
  mode: { type: String, enum: ['ground', 'air'], required: true, default: 'air' },
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital' },
  hospitalSnapshot: {
    name: { type: String, trim: true, maxlength: 220 },
    type: { type: String, enum: ['general', 'specialised'] },
    speciality: { type: String, trim: true },
    lat: { type: Number, min: -90, max: 90 },
    lng: { type: Number, min: -180, max: 180 },
    phone: { type: String, trim: true },
  },
  aircraft: { type: mongoose.Schema.Types.ObjectId, ref: 'Aircraft', required: function isRequiredForAir() { return this.mode === 'air' && !this.fleetId; } },
  fleetId: { type: mongoose.Schema.Types.ObjectId, ref: 'Fleet' },
  tailNumber: { type: String, trim: true },
  journeyStages: { type: [journeyStageSchema], required: true, validate: [function hasCorrectStageCount(stages) { return this.mode === 'ground' ? stages.length === 1 : stages.length === 3; }, 'Journey stages do not match the selected mode'] },
  totalCost: { type: Number, required: true, min: 0 },
  rating: {
    stars: { type: Number, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: 1000 },
    submittedAt: { type: Date },
  },
  status: { type: String, enum: ['scheduled', 'requested', 'confirmed', 'dispatched', 'in-flight', 'arrived', 'in-transit', 'completed', 'cancelled'], default: 'requested', index: true },
}, { timestamps: true });

module.exports = mongoose.model('Booking', bookingSchema);
