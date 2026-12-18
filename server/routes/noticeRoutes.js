const router = require('express').Router();
const controller = require('../controllers/consentController');
const hits = new Map();
router.get('/active', (req, res, next) => {
  const now = Date.now(), key = req.ip || req.socket?.remoteAddress || 'unknown'; const bucket = hits.get(key) || { start: now, count: 0 };
  if (now - bucket.start > 60_000) { bucket.start = now; bucket.count = 0; }
  bucket.count += 1; hits.set(key, bucket);
  if (bucket.count > 60) return res.status(429).json({ message: 'Please wait before refreshing the notices.' });
  next();
}, controller.activeNotices);
module.exports = router;
