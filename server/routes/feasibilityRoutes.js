const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/feasibilityController');
const counters = new Map();
function rateLimit(req, res, next) { const now = Date.now(); const key = String(req.user?._id || req.ip); const recent = (counters.get(key) || []).filter((at) => now - at < 60000); if (recent.length >= 120) return res.status(429).json({ message: 'Too many checklist requests. Try again shortly.' }); recent.push(now); counters.set(key, recent); next(); }
const secured = (...roles) => [auth, rateLimit, requireRole(...roles)];
router.get('/operator/booking/:bookingId', ...secured('operator'), controller.operatorBooking);
router.get('/operator/quote/:quoteId', ...secured('operator'), controller.operatorQuote);
router.patch('/operator/checks/:checkId/items/:key', ...secured('operator'), controller.updateItem);
router.post('/operator/checks/:checkId/decision', ...secured('operator'), controller.decide);
router.get('/rider/:bookingId/status', ...secured('rider'), controller.riderStatus);
router.get('/admin', ...secured('admin'), controller.adminList);
router.get('/admin/templates', ...secured('admin'), controller.adminTemplates);
router.post('/admin/templates', ...secured('admin'), controller.createTemplateVersion);
router.post('/admin/templates/:id/activate', ...secured('admin'), controller.activateTemplate);
router.get('/admin/gate', ...secured('admin'), controller.adminGate);
router.put('/admin/gate', ...secured('admin'), controller.setAdminGate);
module.exports = router;
