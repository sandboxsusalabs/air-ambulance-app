const mongoose = require('mongoose');

const contactSchema = new mongoose.Schema({
  name: { type: String, trim: true, default: '' },
  phone: { type: String, trim: true, default: '' },
  role: { type: String, trim: true, default: '' },
}, { _id: false });

const hospitalProfileSchema = new mongoose.Schema({
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true, unique: true, index: true },
  legalName: { type: String, trim: true, default: '' },
  registrationNumber: { type: String, trim: true, default: '' },
  address: { type: String, trim: true, default: '' },
  contactPersons: { type: [contactSchema], default: [] },
  specialties: { type: [String], default: [] },
  servicesOffered: { type: [String], default: [] },
  receivingCapabilities: {
    icu: { type: Boolean, default: false }, cathLab: { type: Boolean, default: false }, trauma: { type: Boolean, default: false },
    neuroSurgery: { type: Boolean, default: false }, helipad: { type: Boolean, default: false },
  },
  verificationStatus: { type: String, enum: ['pending', 'verified', 'suspended'], default: 'pending', index: true },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  verifiedAt: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('HospitalProfile', hospitalProfileSchema);
