const mongoose = require('mongoose');

const historySchema = new mongoose.Schema({
  listed: { type: Boolean, required: true }, displayName: { type: String, required: true },
  shortDescription: { type: String, maxlength: 200, default: '' }, publicCapabilities: { type: [String], default: [] },
  listingPermissionRef: { type: String, default: '' }, reason: { type: String, required: true },
  changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, at: { type: Date, default: Date.now },
}, { _id: false });
const schema = new mongoose.Schema({
  type: { type: String, enum: ['operator', 'hospital'], required: true, index: true },
  partner: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  slug: { type: String, required: true, unique: true, index: true },
  listed: { type: Boolean, default: false, index: true },
  displayName: { type: String, required: true, trim: true, maxlength: 120 },
  shortDescription: { type: String, trim: true, maxlength: 200, default: '' },
  publicCapabilities: { type: [String], default: [] }, listingPermissionRef: { type: String, trim: true, default: '' },
  listedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, listedAt: { type: Date, default: null },
  history: { type: [historySchema], default: [] },
}, { timestamps: true, versionKey: false });
schema.index({ type: 1, partner: 1 }, { unique: true });
module.exports = mongoose.model('PublicListing', schema);
