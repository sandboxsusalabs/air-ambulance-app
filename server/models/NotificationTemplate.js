const mongoose = require('mongoose');
const schema = new mongoose.Schema({ key: { type: String, required: true, unique: true, trim: true }, channel: { type: String, enum: ['sms', 'email', 'inapp'], required: true }, subject: { type: String, default: '', maxlength: 200 }, body: { type: String, required: true, maxlength: 4000 }, active: { type: Boolean, default: true }, updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null } }, { timestamps: true });
module.exports = mongoose.models.NotificationTemplate || mongoose.model('NotificationTemplate', schema);
