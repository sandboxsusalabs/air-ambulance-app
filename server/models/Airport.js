const mongoose = require('mongoose');

const airportSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, uppercase: true, trim: true, unique: true },
  city: { type: String, required: true, trim: true, index: true },
  lat: { type: Number, required: true, min: -90, max: 90 },
  lng: { type: Number, required: true, min: -180, max: 180 },
}, { timestamps: true });

airportSchema.index({ lat: 1, lng: 1 });
module.exports = mongoose.model('Airport', airportSchema);
