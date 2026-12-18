const mongoose = require('mongoose');

const fareRecordSchema = new mongoose.Schema({
  bookingRef: { type: String, default: null },
  inputs: {
    route: { fromAirport: String, toAirport: String }, distanceKm: Number, flightHours: Number,
    aircraftCategory: String, aircraftId: String, missionType: String,
  },
  ruleId: { type: mongoose.Schema.Types.ObjectId, ref: 'PricingRule', required: true },
  ruleVersion: { type: Number, required: true },
  operatorCharge: { type: Number, required: true, min: 0 },
  aeromedShare: { type: Number, required: true, min: 0 },
  taxes: { gstRate: Number, gstAmount: Number, mandatoryCharges: { type: [mongoose.Schema.Types.Mixed], default: [] }, total: Number, financeNote: String },
  addOns: { type: [new mongoose.Schema({ key: String, label: String, price: { type: Number, min: 0 } }, { _id: false })], default: [] },
  customerTotal: { type: Number, required: true, min: 0 },
  revisions: { type: [new mongoose.Schema({ at: Date, by: String, reason: String, oldTotal: Number, newTotal: Number }, { _id: false })], default: [] },
  overrides: { type: [new mongoose.Schema({ at: Date, by: String, reason: String, approver: String, oldValue: Number, newValue: Number }, { _id: false })], default: [] },
  status: { type: String, enum: ['estimate', 'quoted', 'accepted'], default: 'estimate', index: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

module.exports = mongoose.models.FareRecord || mongoose.model('FareRecord', fareRecordSchema);
