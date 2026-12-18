const router = require('express').Router();
const controller = require('../controllers/pickupEtaController');
const requests = new Map();
function rateLimit(req, res, next) {
  const now = Date.now(); const key = req.ip || 'unknown'; const row = requests.get(key) || { start: now, count: 0 };
  if (now - row.start >= 60_000) { row.start = now; row.count = 0; }
  row.count += 1; requests.set(key, row);
  if (row.count > 12) return res.status(429).json({ message: 'Too many ETA requests. Please wait a minute and refresh.' });
  return next();
}
router.post('/estimate', rateLimit, controller.publicEstimate);
module.exports = router;
