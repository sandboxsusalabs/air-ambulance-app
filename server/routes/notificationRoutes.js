const express = require('express')
const { auth, requireRole } = require('../middleware/auth')
const controller = require('../controllers/notificationController')
const config = require('../config/notifications')

const router = express.Router()
const rate = new Map()
router.use(auth, (req, res, next) => {
  const now = Date.now(), key = String(req.user._id)
  for (const [user, value] of rate) if (now - value.start >= 60000) rate.delete(user)
  const entry = rate.get(key) || { start: now, count: 0 }
  entry.count += 1; rate.set(key, entry)
  if (entry.count > config.perMinuteLimit) return res.status(429).set('Cache-Control', 'no-store').json({ message: 'Too many notification requests. Try again shortly.' })
  next()
})
router.get('/booking/:bookingId', controller.bookingUpdates)
router.patch('/read-all', controller.markAllRead)
router.patch('/:id/read', controller.markRead)
router.get('/admin', requireRole('admin'), controller.adminList)
router.get('/', controller.list)
module.exports = router
