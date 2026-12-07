const mongoose = require('mongoose');
const userSchema = new mongoose.Schema({
  name: { type: String, trim: true, maxlength: 120, default: '' },
  phone: { type: String, required: true, unique: true, trim: true, index: true },
  role: { type: String, required: true, enum: ['rider', 'driver', 'operator', 'admin'] },
}, { timestamps: { createdAt: true, updatedAt: false } });
module.exports = mongoose.model('User', userSchema);
