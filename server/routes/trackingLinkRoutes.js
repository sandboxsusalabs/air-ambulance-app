const express = require('express');
const { auth, requireRole } = require('../middleware/auth');
const c = require('../controllers/trackingLinkController');
const router = express.Router();
const createLimits = new Map();
router.post('/bookings/:id/tracking-links', auth, requireRole('rider'), (req, res, next) => {
  const now = Date.now(), key = `${req.ip}:${req.user._id}`, current = createLimits.get(key) || { started: now, count: 0 };
  if (now - current.started >= 60000) { current.started = now; current.count = 0; }
  current.count += 1; createLimits.set(key, current);
  if (current.count > 10) return res.status(429).json({ message: 'Too many link creation requests. Try again in a minute.' });
  next();
}, c.create);
router.get('/bookings/:id/tracking-links', auth, requireRole('rider'), c.listMine);
router.delete('/bookings/:id/tracking-links/:linkId', auth, requireRole('rider'), c.revokeMine);
router.get('/public/track/:token', c.publicTrack);
router.get('/admin/tracking-links', auth, requireRole('admin'), c.adminList);
router.post('/admin/tracking-links/:linkId/revoke', auth, requireRole('admin'), c.adminRevoke);
module.exports = router;
