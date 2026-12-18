const PartnerOnboarding = require('../models/PartnerOnboarding');
async function isPartnerSuspended(type, organizationId) {
  if (!organizationId) return false;
  const field = type === 'hospital' ? 'hospital' : 'operator';
  return Boolean(await PartnerOnboarding.exists({ type, [field]: organizationId, status: 'suspended' }));
}
module.exports = { isPartnerSuspended };
