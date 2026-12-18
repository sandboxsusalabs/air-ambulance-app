const mongoose = require('mongoose');
const schema = new mongoose.Schema({ booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null, index: true }, user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true }, reason: { type: String, required: true, trim: true, maxlength: 500 }, placedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, placedAt: { type: Date, default: Date.now }, releasedAt: { type: Date, default: null }, releasedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null } }, { timestamps: true });
schema.index({ booking: 1, releasedAt: 1 }); schema.index({ user: 1, releasedAt: 1 });
module.exports = mongoose.models.LegalHold || mongoose.model('LegalHold', schema);
