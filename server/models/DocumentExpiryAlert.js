const mongoose = require('mongoose');
module.exports = mongoose.model('DocumentExpiryAlert', new mongoose.Schema({ document: { type: mongoose.Schema.Types.ObjectId, required: true }, expiryAt: { type: Date, required: true }, days: { type: Number, required: true }, sentAt: { type: Date, default: Date.now } }, { timestamps: false }).index({ document: 1, expiryAt: 1, days: 1 }, { unique: true }));
