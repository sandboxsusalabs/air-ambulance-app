const mongoose = require('mongoose');

const pricingRuleSchema = new mongoose.Schema({
  version: { type: Number, required: true, min: 1 },
  name: { type: String, required: true, trim: true },
  active: { type: Boolean, default: true, index: true },
  aircraftCategory: { type: String, trim: true, default: null },
  distanceBand: { minKm: { type: Number, min: 0 }, maxKm: { type: Number, min: 0 } },
  routeFrom: { type: String, trim: true, uppercase: true, default: null },
  routeTo: { type: String, trim: true, uppercase: true, default: null },
  aeromedFixedShare: { type: Number, required: true, min: 0 },
  createdBy: { type: String, required: true, trim: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

pricingRuleSchema.index({ name: 1, version: 1 }, { unique: true });
module.exports = mongoose.models.PricingRule || mongoose.model('PricingRule', pricingRuleSchema);
