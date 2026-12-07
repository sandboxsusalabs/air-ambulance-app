const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  companyName: { type: String, required: true, trim: true, unique: true }, city: { type: String, required: true, index: true },
  contactPhone: { type: String, required: true }, baseAirports: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Airport' }],
  users: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
}, { timestamps: true });
module.exports = mongoose.model('AirOperator', schema);
