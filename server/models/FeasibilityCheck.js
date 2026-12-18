const mongoose = require('mongoose');
const itemSchema = new mongoose.Schema({ key: { type: String, required: true }, state: { type: String, enum: ['pass','fail','not_applicable','pending'], default: 'pending' }, note: { type: String, default: '', maxlength: 500 }, checkedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, checkedAt: { type: Date, default: null } }, { _id: false });
const eventSchema = new mongoose.Schema({ action: { type: String, required: true }, at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, role: { type: String, default: '' }, note: { type: String, default: '', maxlength: 500 }, itemKey: { type: String, default: '' }, fromState: { type: String, default: '' }, toState: { type: String, default: '' }, overall: { type: String, default: '' } }, { _id: false });
const schema = new mongoose.Schema({ booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null, index: true }, airDuty: { type: mongoose.Schema.Types.ObjectId, ref: 'Duty', default: null, index: true }, quote: { type: mongoose.Schema.Types.ObjectId, ref: 'Quote', default: null }, operator: { type: mongoose.Schema.Types.ObjectId, ref: 'AirOperator', required: true, index: true }, template: { type: mongoose.Schema.Types.ObjectId, ref: 'FeasibilityTemplate', required: true }, templateVersion: { type: Number, required: true }, items: { type: [itemSchema], default: [] }, overall: { type: String, enum: ['not_started','in_progress','cleared','not_cleared'], default: 'not_started', index: true }, clearedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, clearedAt: { type: Date, default: null }, decisionNote: { type: String, default: '', maxlength: 500 }, disclaimer: { type: String, required: true }, timeline: { type: [eventSchema], default: [] } }, { timestamps: true });
schema.pre('validate', function requireMissionRef() { if (!this.booking && !this.quote) this.invalidate('booking', 'A booking or quote reference is required.'); if (this.booking && !this.airDuty) this.invalidate('airDuty', 'A linked air duty is required for a booking feasibility check.'); });
schema.index({ booking: 1, airDuty: 1 }, { unique: true, partialFilterExpression: { booking: { $type: 'objectId' }, airDuty: { $type: 'objectId' } } });
schema.index({ quote: 1 }, { unique: true, partialFilterExpression: { quote: { $type: 'objectId' } } });
schema.pre('save', async function preserveTimeline() {
  if (this.isNew) return;
  const prior = await this.constructor.findById(this._id).select('timeline').lean();
  if (!prior) return;
  const before = prior.timeline || []; const after = this.timeline || [];
  if (after.length < before.length || before.some((entry, index) => JSON.stringify(entry) !== JSON.stringify(after[index]?.toObject?.() || after[index]))) {
    throw new Error('Feasibility checklist history is append-only.');
  }
});
for (const operation of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne']) {
  schema.pre(operation, function preserveTimelineQuery() {
    const update = this.getUpdate() || {};
    if (Object.keys(update).some((key) => key === 'timeline' || key.startsWith('timeline.') || Object.keys(update[key] || {}).some((field) => field === 'timeline' || field.startsWith('timeline.')))) {
      throw new Error('Feasibility checklist history is append-only.');
    }
  });
}
for (const operation of ['deleteOne', 'deleteMany', 'findOneAndDelete']) schema.pre(operation, function preserveChecklist() { throw new Error('Feasibility checklists are retained as an audit history.'); });
module.exports = mongoose.model('FeasibilityCheck', schema);
