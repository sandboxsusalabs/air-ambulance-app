const mongoose = require('mongoose');

const treatmentSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  minCost: { type: Number, required: true, min: 0 },
  maxCost: { type: Number, required: true, min: 0 },
}, { _id: false });

const hospitalSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, unique: true },
  city: { type: String, required: true, trim: true, index: true },
  type: { type: String, enum: ['general', 'specialised'], default: 'specialised', index: true },
  speciality: { type: String, trim: true, default: '' },
  phone: { type: String, trim: true, default: '' },
  state: { type: String, required: true, trim: true },
  address: { type: String, required: true, trim: true },
  lat: { type: Number, required: true, min: -90, max: 90 },
  lng: { type: Number, required: true, min: -180, max: 180 },
  rating: { type: Number, min: 0, max: 5, default: 4.2 },
  image: { type: String, default: '' },
  beds: { type: Number, min: 0, default: 100 },
  accreditation: { type: [String], default: [] },
  specialties: { type: [String], default: [] },
  treatments: { type: [treatmentSchema], default: [] },
}, { timestamps: true });

hospitalSchema.index({ city: 1, name: 1 });
module.exports = mongoose.model('Hospital', hospitalSchema);
