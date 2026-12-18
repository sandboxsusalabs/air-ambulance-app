const mongoose = require('mongoose')
const Notification = require('../models/Notification')
const User = require('../models/User')
const Booking = require('../models/Booking')
const { events } = require('../config/notificationEvents')
const { listForUser, safeNotification } = require('../services/notificationService')
const config = require('../config/notifications')

const badId = (value) => !mongoose.isValidObjectId(value)
const fail = (res, status, message) => res.status(status).json({ message })
function escaped(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }

exports.list = async (req, res, next) => {
  try {
    if (req.query.unread !== undefined && !['true', 'false'].includes(req.query.unread)) return fail(res, 400, 'unread must be true or false.')
    const result = await listForUser(req.user, { unread: req.query.unread === 'true', limit: req.query.limit, before: req.query.before })
    return res.json(result)
  } catch (error) { return next(error) }
}
exports.bookingUpdates = async (req, res, next) => {
  try {
    if (badId(req.params.bookingId)) return fail(res, 400, 'Invalid booking id.')
    const booking = await Booking.findById(req.params.bookingId).select('_id rider').lean()
    if (!booking || (req.user.role !== 'admin' && String(booking.rider) !== String(req.user._id))) return fail(res, 404, 'Booking updates not found.')
    const filter = { bookingId: booking._id }
    if (req.user.role !== 'admin') filter.user = req.user._id
    const rows = await Notification.find(filter).sort({ createdAt: 1 }).limit(100).lean()
    return res.json({ notifications: rows.map(safeNotification) })
  } catch (error) { return next(error) }
}
exports.markRead = async (req, res, next) => {
  try {
    if (badId(req.params.id)) return fail(res, 400, 'Invalid notification id.')
    const row = await Notification.findOneAndUpdate({ _id: req.params.id, user: req.user._id, readAt: null }, { $set: { readAt: new Date() } }, { returnDocument: 'after' }).lean()
    if (!row) {
      const exists = await Notification.exists({ _id: req.params.id, user: req.user._id })
      return exists ? res.json({ message: 'Notification already read.' }) : fail(res, 404, 'Notification not found.')
    }
    return res.json({ notification: safeNotification(row) })
  } catch (error) { return next(error) }
}
exports.markAllRead = async (req, res, next) => {
  try {
    const result = await Notification.updateMany({ user: req.user._id, readAt: null }, { $set: { readAt: new Date() } })
    return res.json({ updated: result.modifiedCount || 0 })
  } catch (error) { return next(error) }
}
exports.adminList = async (req, res, next) => {
  try {
    const filter = {}
    if (req.query.event) {
      if (!Object.hasOwn(events, req.query.event)) return fail(res, 400, 'Unknown notification event.')
      filter.eventKey = req.query.event
    }
    if (req.query.bookingRef) {
      if (typeof req.query.bookingRef !== 'string' || req.query.bookingRef.length > 80) return fail(res, 400, 'bookingRef filter is too long.')
      filter.bookingRef = { $regex: escaped(req.query.bookingRef), $options: 'i' }
    }
    if (req.query.from || req.query.to) {
      const range = {}
      if (req.query.from) { const date = new Date(req.query.from); if (Number.isNaN(date.getTime())) return fail(res, 400, 'Invalid from date.'); range.$gte = date }
      if (req.query.to) { const date = new Date(req.query.to); if (Number.isNaN(date.getTime())) return fail(res, 400, 'Invalid to date.'); date.setHours(23, 59, 59, 999); range.$lte = date }
      filter.createdAt = range
    }
    if (req.query.role) {
      if (!['rider', 'driver', 'operator', 'hospital', 'admin'].includes(req.query.role)) return fail(res, 400, 'Invalid recipient role.')
      filter.user = { $in: await User.find({ role: req.query.role }).distinct('_id') }
    }
    const [rows, unreadCount, readCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(Math.min(100, Math.max(1, Number(req.query.limit) || 50))).populate('user', 'role').lean(),
      Notification.countDocuments({ ...filter, readAt: null }),
      Notification.countDocuments({ ...filter, readAt: { $ne: null } }),
    ])
    return res.json({ notifications: rows.map((row) => ({ ...safeNotification(row), recipientRole: row.user?.role || '' })), unreadCount, readCount })
  } catch (error) { return next(error) }
}
