const AdminAuditEvent = require('../models/AdminAuditEvent');
async function logAdminAction({ actor, action, targetType, targetId, reason, before = null, after = null, ip = '' }) {
  return AdminAuditEvent.create({ actor: actor?._id || actor, action, targetType, targetId: String(targetId), reason, before, after, ip: String(ip || '').slice(0, 100) });
}
module.exports = { logAdminAction };
