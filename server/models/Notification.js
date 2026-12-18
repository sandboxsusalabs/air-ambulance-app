const mongoose = require('mongoose')
const { events } = require('../config/notificationEvents')

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  eventKey: { type: String, required: true, enum: Object.keys(events), index: true },
  title: { type: String, required: true, maxlength: 120 }, body: { type: String, required: true, maxlength: 300 },
  link: { type: String, required: true, maxlength: 300 }, bookingRef: { type: String, default: '', maxlength: 80 },
  bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null, index: true },
  readAt: { type: Date, default: null, index: true }, createdAt: { type: Date, default: Date.now, immutable: true, index: true },
  dedupeKey: { type: String, required: true, unique: true, immutable: true, maxlength: 300 },
}, { versionKey: false, timestamps: false })
schema.index({ user: 1, createdAt: -1 })
schema.index({ createdAt: 1, readAt: 1 })
module.exports = mongoose.models.Notification || mongoose.model('Notification', schema)
