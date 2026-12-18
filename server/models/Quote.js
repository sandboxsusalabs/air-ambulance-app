const mongoose = require('mongoose');

const pointSchema = new mongoose.Schema({ name: String, lat: Number, lng: Number }, { _id: false });
const stageSchema = new mongoose.Schema({ type: String, origin: String, destination: String, distance: Number, time: Number, cost: Number }, { _id: false });
const patientSchema = new mongoose.Schema({ name: String, age: Number, gender: String, phone: String, condition: String, attendants: Number, pickupTime: Date, emergencyLevel: String, lat: Number, lng: Number }, { _id: false });
const hospitalSnapshotSchema = new mongoose.Schema({ name: String, type: String, speciality: String, lat: Number, lng: Number, phone: String }, { _id: false });

const quoteSchema = new mongoose.Schema({
  requestRef: { type: String, required: true, index: true },
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null, index: true },
  bookingRef: { type: String, default: '' },
  rider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  operator: { type: mongoose.Schema.Types.ObjectId, ref: 'AirOperator', required: true, index: true },
  fleet: { type: mongoose.Schema.Types.ObjectId, ref: 'Fleet', required: true },
  status: { type: String, enum: ['requested', 'quoted', 'accepted', 'declined', 'expired', 'revised', 'withdrawn'], default: 'requested', index: true },
  missionType: { type: String, trim: true, maxlength: 60 },
  missionDetails: { type: mongoose.Schema.Types.Mixed, default: undefined },
  needsOpsReview: { type: Boolean, default: false },
  aircraftPositioningMinutes: { type: Number, min: 0, max: 1440 },
  fareRecord: { type: mongoose.Schema.Types.ObjectId, ref: 'FareRecord', default: null },
  operatorCharge: { type: Number, min: 0, select: false },
  customerTotal: { type: Number, min: 0, default: null },
  customerAirFare: { type: Number, min: 0, default: null },
  addOns: { type: [mongoose.Schema.Types.Mixed], default: [] },
  taxes: { type: mongoose.Schema.Types.Mixed, default: null },
  inclusions: { type: [String], default: [] },
  exclusions: { type: [String], default: [] },
  validUntil: { type: Date, required: true, index: true },
  responseTargetMinutes: { type: Number, default: 15, min: 1, max: 1440 },
  operatorUpdatedAt: { type: Date, default: null },
  cancellationTerms: { type: String, default: '' },
  paymentTerms: { type: String, default: '' },
  notes: { type: String, default: '' },
  messages: [{ at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, body: { type: String, required: true, maxlength: 1000 } }],
  seenBy: [{ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, seenAt: { type: Date, required: true } }],
  mission: {
    patient: patientSchema,
    mode: { type: String, enum: ['air'], default: 'air' },
    type: { type: String, enum: ['instant'], default: 'instant' },
    hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', default: null },
    hospitalSnapshot: { type: hospitalSnapshotSchema, default: undefined },
    fleet: { type: mongoose.Schema.Types.ObjectId, ref: 'Fleet' },
    aircraftCategory: String,
    departureAirportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Airport' },
    arrivalAirportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Airport' },
    tailNumber: String,
    journeyStages: { type: [stageSchema], default: [] },
    airports: { departure: pointSchema, arrival: pointSchema },
    distanceKm: Number,
    flightHours: Number,
    addOnKeys: { type: [String], default: [] },
    assumptions: { type: [String], default: [] },
  },
  revisions: [{ at: { type: Date, default: Date.now }, reason: { type: String, required: true }, oldTotal: { type: Number, required: true }, newTotal: { type: Number, required: true }, approved: { type: Boolean, default: false }, termsVersion: Number }],
  timeline: [{ status: { type: String, required: true }, at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null } }],
  termsVersion: { type: Number, default: 0 },
  declineReason: { type: String, default: '' },
  acceptedAt: { type: Date, default: null },
}, { timestamps: true });

quoteSchema.index({ rider: 1, createdAt: -1 });
quoteSchema.index({ operator: 1, status: 1, validUntil: 1 });
module.exports = mongoose.models.Quote || mongoose.model('Quote', quoteSchema);
