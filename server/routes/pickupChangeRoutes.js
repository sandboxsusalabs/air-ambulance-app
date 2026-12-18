const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/pickupChangeController');
const buckets = new Map();
function rateLimit(req, res, next) { const key = `${req.user?._id || req.ip}:${Math.floor(Date.now() / 60000)}`; const count = (buckets.get(key) || 0) + 1; buckets.set(key, count); if (count > 20) return res.status(429).json({ message: 'Too many pickup change requests. Try again in a minute.' }); for (const bucket of buckets.keys()) if (!bucket.endsWith(`:${Math.floor(Date.now() / 60000)}`)) buckets.delete(bucket); return next(); }
router.use(auth);
router.get('/bookings/:id/pickup', requireRole('rider', 'driver', 'operator', 'admin'), controller.current);
router.post('/bookings/:id/pickup-change/preview', rateLimit, requireRole('rider', 'driver', 'operator', 'admin'), controller.preview);
router.post('/bookings/:id/pickup-change', rateLimit, requireRole('rider', 'driver', 'operator', 'admin'), controller.create);
router.get('/admin/pickup-changes', requireRole('admin'), controller.pending);
router.post('/admin/pickup-changes/:changeId/review', requireRole('admin'), controller.review);
module.exports = router;
