const mongoose = require('mongoose');
const schema = new mongoose.Schema({ consent: { type: mongoose.Schema.Types.ObjectId, ref: 'ConsentRecord', required: true, index: true }, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, note: { type: String, required: true, trim: true, maxlength: 1000 }, at: { type: Date, default: Date.now, immutable: true } }, { versionKey: false });
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete']) schema.pre(op, function appendOnlyReview() { throw new Error('Consent reviews are append-only.'); });
module.exports = mongoose.models.ConsentReview || mongoose.model('ConsentReview', schema);
