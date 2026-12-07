const mongoose = require('mongoose');
const driverSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  vehicleType: { type: String, enum: ['BLS', 'ALS'], required: true }, vehicleNumber: { type: String, required: true, unique: true },
  licenseNo: { type: String, required: true, unique: true }, city: { type: String, required: true, index: true },
  location: { lat: Number, lng: Number, updatedAt: { type: Date, default: Date.now } },
  isOnline: { type: Boolean, default: false }, isAvailable: { type: Boolean, default: true },
  currentDutyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Duty' }, rating: { type: Number, min: 0, max: 5, default: 5 },
  stats: { accepted: { type: Number, default: 0 }, declined: { type: Number, default: 0 }, missed: { type: Number, default: 0 }, completed: { type: Number, default: 0 } },
  strikes: { type: Number, default: 0, min: 0 },
  missesInRow: { type: Number, default: 0, min: 0 },
}, { timestamps: true });
module.exports = mongoose.model('Driver', driverSchema);
