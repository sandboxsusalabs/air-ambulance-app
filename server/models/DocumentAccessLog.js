const mongoose = require('mongoose');
const schema = new mongoose.Schema({ document: { type: mongoose.Schema.Types.ObjectId, ref: 'OperatorDocument', required: true, index: true }, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, role: { type: String, required: true }, action: { type: String, enum: ['view','download','upload','review'], required: true }, at: { type: Date, default: Date.now, index: true } });
for (const method of ['updateOne','updateMany','findOneAndUpdate','replaceOne','deleteOne','deleteMany','findOneAndDelete']) schema.pre(method, function blockMutation() { throw new Error('Document access logs are append-only.'); });
schema.pre('save', function blockExisting() { if (!this.isNew) throw new Error('Document access logs are append-only.'); });
module.exports = mongoose.model('DocumentAccessLog', schema);
