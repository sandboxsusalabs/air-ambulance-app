const mongoose = require('mongoose');
const routeSchema = new mongoose.Schema({
  from: { type: mongoose.Schema.Types.ObjectId, ref: 'Airport' },
  to: { type: mongoose.Schema.Types.ObjectId, ref: 'Airport' },
}, { _id: false });

const fleetSchema = new mongoose.Schema({
  tailNumber: { type: String, required: true, unique: true, uppercase: true, trim: true },
  aircraftType: { type: String, required: true, trim: true },
  model: { type: String, required: true, trim: true },
  baseAirport: { type: mongoose.Schema.Types.ObjectId, ref: 'Airport', required: true, index: true },
  status: { type: String, enum: ['available', 'on_mission', 'maintenance', 'returning'], default: 'available', index: true },
  currentRoute: { type: routeSchema, default: undefined },
  eta: { type: Number, min: 0 },
  capacity: { type: Number, required: true, min: 1 },
  cruiseSpeed: { type: Number, required: true, min: 1 },
  pricePerKm: { type: Number, required: true, min: 0 },
  equipment: { type: [String], default: [] },
  staff: { doctors: { type: Number, default: 0 }, paramedics: { type: Number, default: 0 }, nurses: { type: Number, default: 0 } },
  facilities: { type: [String], default: [] },
  pilotName: { type: String, default: '' },
  operator: { type: mongoose.Schema.Types.ObjectId, ref: 'AirOperator', index: true },
  pilots: [{ name: { type: String, required: true }, licenseNo: { type: String, required: true }, status: { type: String, enum: ['available', 'on_duty', 'off_duty'], default: 'available' } }],
  lastServiced: { type: Date },
  image: { type: String, default: '' },
}, { timestamps: true });

module.exports = mongoose.model('Fleet', fleetSchema);
