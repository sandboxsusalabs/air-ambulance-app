const fare = require('./fare');
const referrals = require('./referrals');
const capacity = require('./hospitalCapacity');
module.exports = [
  { key: 'quote.responseTargetMinutes', value: 15, type: 'number', description: 'Target time for an operator to respond to a quote request.' },
  { key: 'referral.responseTargetMinutes', value: referrals.responseTargetMinutes, type: 'number', description: 'Hospital referral response target in minutes.' },
  { key: 'hospitalCapacity.validityHours', value: capacity.defaultValidityHours, type: 'number', description: 'Hours before a capacity update becomes stale.' },
  { key: 'fare.gstPercent', value: fare.defaultGstRate * 100, type: 'number', description: 'GST percentage applied by the fare engine.' },
  { key: 'quote.defaultValidityOptions', value: [2, 6, 12, 24], type: 'list', description: 'Allowed quote validity options in hours.' },
  { key: 'quote.defaultCancellationTerms', value: 'Cancellation terms will be confirmed by the operator before acceptance.', type: 'text', description: 'Default cancellation terms shown with quotes.' },
  { key: 'partner.staleAfterDays', value: 30, type: 'number', description: 'Days without updated evidence before partner data is considered stale.' },
  { key: 'FEASIBILITY_GATE', value: 'false', type: 'text', description: 'When enabled, require a cleared feasibility checklist before an operator departs or enters flight.' },
];
