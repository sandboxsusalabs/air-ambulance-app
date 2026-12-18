const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  sequence: { type: Number, required: true, unique: true, index: true }, booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null, index: true }, bookingRef: { type: String, default: '', trim: true },
  quote: { type: mongoose.Schema.Types.ObjectId, ref: 'Quote', default: null, index: true }, quoteRef: { type: String, default: '', trim: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  noticeVersions: { privacy: { type: String, required: true }, terms: { type: String, required: true }, disclaimer: { type: String, required: true } },
  purposes: { type: [String], enum: ['privacy', 'terms', 'disclaimer'], default: [] }, givenBy: { type: String, enum: ['patient', 'representative'], required: true },
  relationship: { type: String, enum: ['self', 'spouse', 'parent', 'child', 'relative', 'friend', 'hospital staff', 'other'], required: true },
  basis: { type: String, enum: ['consent', 'emergency_authority'], required: true }, emergencyNote: { type: String, default: '', maxlength: 500 },
  method: { type: String, enum: ['web', 'android app'], required: true }, appVersion: { type: String, default: '', maxlength: 40 },
  at: { type: Date, required: true, immutable: true }, previousHash: { type: String, default: '' }, hash: { type: String, required: true, immutable: true },
}, { timestamps: false, versionKey: false });
schema.pre('save', function appendOnly() { if (!this.isNew) throw new Error('Consent records are immutable.'); });
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'findOneAndRemove']) schema.pre(op, function appendOnlyQuery() { throw new Error('Consent records are immutable.'); });
module.exports = mongoose.models.ConsentRecord || mongoose.model('ConsentRecord', schema);
