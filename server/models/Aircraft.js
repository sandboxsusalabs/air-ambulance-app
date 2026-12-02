const mongoose = require('mongoose');

const aircraftSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, unique: true },
  type: { type: String, required: true, trim: true },
  capacity: { type: Number, required: true, min: 1 },
  speed: { type: Number, required: true, min: 1 },
  equipment: { type: [String], default: [] },
  staff: { type: [String], default: [] },
  facilities: { type: [String], default: [] },
  image: { type: String, default: '' },
  pricePerKm: { type: Number, required: true, min: 0 },
}, { timestamps: true });

module.exports = mongoose.model('Aircraft', aircraftSchema);
