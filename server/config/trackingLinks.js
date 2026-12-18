const { getSetting } = require('../services/settingService');
async function rules() {
  const expiry = Number(await getSetting('trackingLinkDefaultExpiryHours', 24));
  const grace = Number(await getSetting('trackingLinkGraceHours', process.env.TRACKING_LINK_GRACE_HOURS || 2));
  return { defaultExpiryHours: Number.isFinite(expiry) ? expiry : 24, graceHours: Number.isFinite(grace) ? grace : 2, maxActive: 5 };
}
module.exports = { rules };
