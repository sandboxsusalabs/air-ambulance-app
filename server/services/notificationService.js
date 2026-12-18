const mongoose = require('mongoose')
const Notification = require('../models/Notification')
const User = require('../models/User')
const Booking = require('../models/Booking')
const Duty = require('../models/Duty')
const Driver = require('../models/Driver')
const AirOperator = require('../models/AirOperator')
const HospitalAccount = require('../models/HospitalAccount')
const Quote = require('../models/Quote')
const Referral = require('../models/Referral')
const LocationChange = require('../models/LocationChange')
const FeasibilityCheck = require('../models/FeasibilityCheck')
const { events } = require('../config/notificationEvents')
const retention = require('../config/notifications')

const id = (value) => value == null ? '' : String(value._id || value)
const cleanText = (value, max = 80) => String(value || '').replace(/[\r\n<>]/g, ' ').trim().slice(0, max)
function cityName(value) {
  const text = cleanText(value, 180)
  const match = text.match(/\(([A-Z]{3})\)/)
  if (match) return text.split('(')[0].trim().slice(0, 80)
  return text.split(',').map((part) => part.trim()).filter(Boolean).at(-1)?.slice(0, 80) || ''
}
function formatTemplate(template, values) {
  return template.replace(/\{([^}]+)\}/g, (_match, key) => cleanText(values[key], key === 'bookingRef' ? 80 : 80))
}
function safeStatus(value) { return cleanText(value, 40).replace(/[^a-zA-Z0-9 _-]/g, '') }

async function loadContext(payload = {}) {
  let quote = payload.quote || null
  let referral = payload.referral || null
  let duty = payload.duty || null
  let change = payload.change || payload.locationChange || null
  let check = null
  if (payload.feasibilityCheckId || payload.checkId) check = await FeasibilityCheck.findById(payload.feasibilityCheckId || payload.checkId).select('booking airDuty operator').lean()
  if (payload.changeId && !change) change = await LocationChange.findById(payload.changeId).select('booking duty status').lean()
  if (payload.quoteId && !quote) quote = await Quote.findById(payload.quoteId).select('booking rider operator status requestRef mission').lean()
  if (payload.referralId && !referral) referral = await Referral.findById(payload.referralId).select('booking hospital status').lean()
  const dutyId = id(duty?._id || payload.dutyId || (change && change.duty) || check?.airDuty)
  if (dutyId && mongoose.isValidObjectId(dutyId) && !duty) duty = await Duty.findById(dutyId).select('booking legIndex type status assignedTo pickup drop').lean()
  const bookingId = id(payload.bookingId || payload.booking?._id || payload.booking || duty?.booking || quote?.booking || referral?.booking || change?.booking || check?.booking)
  let booking = payload.booking && typeof payload.booking === 'object' ? payload.booking : null
  if (bookingId && mongoose.isValidObjectId(bookingId) && (!booking || !booking.reference || !booking.rider)) {
    booking = await Booking.findById(bookingId).select('reference rider hospital hospitalSnapshot type scheduledFor overallStatus status journeyStages patient.pickupAddress').lean()
  }
  if (!quote && payload.quote?._id) quote = payload.quote
  if (quote && !quote.requestRef && quote._id) quote = await Quote.findById(quote._id).select('booking rider operator status requestRef mission').lean()
  if (!referral && payload.referral?._id) referral = payload.referral
  if (referral && !referral.hospital) referral = await Referral.findById(referral._id).select('booking hospital status').lean()
  return { payload, booking, bookingId, duty, quote, referral, change, check }
}

async function recipientIds(eventKey, context) {
  const event = events[eventKey]
  const { booking, duty, quote, referral, check, payload } = context
  const ids = []
  for (const role of event.recipients) {
    if (role === 'rider') {
      const recipient = booking?.rider || quote?.rider
      if (recipient) ids.push(recipient)
    } else if (role === 'driver') {
      const assigned = duty?.assignedTo?.kind === 'driver' ? duty.assignedTo.ref : null
      const driver = assigned ? await Driver.findById(assigned).select('user').lean() : null
      if (driver?.user) ids.push(driver.user)
    } else if (role === 'operator') {
      const operatorId = duty?.assignedTo?.kind === 'operator' ? duty.assignedTo.ref : quote?.operator || check?.operator || payload.operatorId
      if (operatorId) {
        const operator = await AirOperator.findById(operatorId).select('users').lean()
        ids.push(...(operator?.users || []))
      }
    } else if (role === 'hospital') {
      const hospitalId = booking?.hospital || referral?.hospital
      if (hospitalId) {
        const accounts = await HospitalAccount.find({ hospital: hospitalId, active: true }).select('user').lean()
        ids.push(...accounts.map((account) => account.user))
      }
    } else if (role === 'admin') {
      const admins = await User.find({ role: 'admin', suspended: { $ne: true } }).select('_id').lean()
      ids.push(...admins.map((admin) => admin._id))
    }
  }
  const distinct = [...new Set(ids.map(id).filter((value) => mongoose.isValidObjectId(value)))]
  if (!distinct.length) return []
  const active = await User.find({ _id: { $in: distinct }, suspended: { $ne: true } }).select('_id').lean()
  return active.map((user) => user._id)
}

function linkFor(eventKey, role, context) {
  const { bookingId, quote, referral, payload } = context
  if (events[eventKey].link === 'quote') return role === 'operator' || role === 'admin' ? '/operator' : `/quote/${id(quote?._id || payload.quoteId)}`
  if (events[eventKey].link === 'referral') return role === 'hospital' ? `/hospital/referrals/${id(referral?._id || payload.referralId)}` : role === 'admin' ? '/admin/referrals' : `/track/${bookingId}`
  if (role === 'admin') return '/admin'
  if (role === 'hospital') return '/hospital'
  if (role === 'operator') return '/operator'
  if (role === 'driver') return '/driver'
  return bookingId ? `/track/${bookingId}` : '/my-bookings'
}

async function publish(eventKey, input = {}) {
  const event = events[eventKey]
  if (!event) throw new Error(`Unknown notification event: ${eventKey}`)
  const context = input.context || await loadContext(input)
  const { booking, bookingId, duty, quote, referral, payload } = context
  const bookingRef = cleanText(booking?.reference || quote?.requestRef || payload.bookingRef || '', 80)
  const fromCity = cityName(duty?.pickup?.name || quote?.mission?.airports?.departure?.name || booking?.journeyStages?.[0]?.origin)
  const toCity = cityName(duty?.drop?.name || quote?.mission?.airports?.arrival?.name || booking?.journeyStages?.at(-1)?.destination || booking?.hospitalSnapshot?.name)
  const etaSource = booking?.scheduledFor || payload.etaTime
  const etaTime = etaSource && Number.isFinite(new Date(etaSource).getTime()) ? new Date(etaSource).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''
  const status = safeStatus(payload.status || duty?.status || quote?.status || referral?.status || booking?.overallStatus)
  const orgName = cleanText(payload.orgName || '', 80)
  const values = { bookingRef, fromCity, toCity, status, etaTime, orgName, minutes: cleanText(payload.minutes || '', 8) }
  const recipients = await recipientIds(eventKey, context)
  const stage = cleanText(payload.stage || status || eventKey, 40)
  const resourceId = bookingId || id(duty?._id) || id(quote?._id) || id(referral?._id) || id(context.change?._id) || id(context.check?._id) || 'general'
  const created = []
  for (const recipient of recipients) {
    const user = await User.findById(recipient).select('role suspended').lean()
    if (!user || user.suspended) continue
    const bodyTemplate = user.role === 'rider' && event.riderBody ? event.riderBody : event.body
    const row = {
      user: recipient, eventKey, title: formatTemplate(event.title, values), body: formatTemplate(bodyTemplate, values),
      link: linkFor(eventKey, user.role, context), bookingRef,
      bookingId: bookingId && mongoose.isValidObjectId(bookingId) ? bookingId : null,
      dedupeKey: `${eventKey}:${resourceId}:${id(recipient)}:${stage}`,
    }
    try {
      const notification = await Notification.create(row)
      created.push(notification)
      const realtime = require('./realtimeService')
      realtime.emitNotification(recipient, safeNotification(notification))
    } catch (error) { if (error.code !== 11000) throw error }
  }
  return created
}

function safeNotification(row) {
  return { _id: String(row._id), eventKey: row.eventKey, title: row.title, body: row.body, link: row.link, bookingRef: row.bookingRef, readAt: row.readAt, createdAt: row.createdAt }
}

function mappedEvents(event, payload = {}) {
  if (payload.notificationEventKey && events[payload.notificationEventKey]) return [payload.notificationEventKey]
  if (event === 'duty:updated') {
    const duty = payload.duty || payload
    const leg = Number(duty.legIndex || payload.legIndex)
    const status = payload.status || duty.status
    if (payload.pickupChanged) return ['pickup_change_applied']
    if (status === 'unassigned') return ['duty_unassigned']
    if (status === 'cancelled') return ['booking_cancelled']
    if (status === 'accepted') return leg === 2 ? ['air_duty_accepted', 'crew_briefed'] : leg === 3 ? ['leg3_assigned'] : ['driver_assigned']
    if (status === 'en_route_to_pickup') return leg === 3 ? ['leg3_en_route'] : leg === 2 ? ['departed'] : ['en_route_to_pickup']
    if (status === 'arrived_pickup') return leg === 3 ? ['leg3_arrived'] : leg === 2 ? ['in_flight'] : ['arrived_pickup']
    if (status === 'patient_onboard') return ['patient_onboard']
    if (status === 'in_transit') return leg === 2 ? ['in_flight'] : []
    if (status === 'completed' && leg === 2) return ['landed']
    return []
  }
  if (event === 'booking:updated') {
    const booking = payload.booking || payload
    if (booking.overallStatus === 'cancelled' || booking.status === 'cancelled') return ['booking_cancelled']
    if (booking.overallStatus === 'completed') return ['journey_completed']
    if (booking.overallStatus === 'in flight') return ['in_flight']
    if (booking.overallStatus === 'searching') return ['dispatch_started']
    return []
  }
  if (event === 'quote:new') return ['quote_requested']
  if (event === 'quote:updated') {
    const status = payload.quote?.status || payload.status
    return ({ quoted: ['quote_sent'], revised: ['quote_revised'], accepted: ['quote_accepted'], declined: ['quote_declined'], expired: ['quote_expired'] })[status] || []
  }
  if (event === 'referral:updated') {
    const status = payload.status || payload.referral?.status
    return ({ sent: ['referral_sent'], accepted: ['referral_accepted'], declined: ['referral_declined'], more_info_requested: ['referral_more_info'], cancelled: ['referral_cancelled'] })[status] || []
  }
  if (event === 'pickup-change:pending') return ['pickup_change_pending']
  if (event === 'pickup-change:rejected') return ['pickup_change_rejected']
  if (event === 'feasibility:not_cleared') return ['feasibility_not_cleared']
  return []
}

async function publishFromRealtime(event, payload) {
  for (const eventKey of mappedEvents(event, payload)) await publish(eventKey, payload)
}

async function listForUser(user, { unread = false, limit = 30, before = null } = {}) {
  const filter = { user: user._id }
  if (unread) filter.readAt = null
  if (before && Number.isFinite(new Date(before).getTime())) filter.createdAt = { $lt: new Date(before) }
  const rows = await Notification.find(filter).sort({ createdAt: -1 }).limit(Math.min(retention.listLimit, Math.max(1, Number(limit) || 30))).lean()
  const unreadCount = await Notification.countDocuments({ user: user._id, readAt: null })
  return { notifications: rows.map(safeNotification), unreadCount }
}

async function cleanupOldRead(now = new Date()) {
  const cutoff = new Date(now.getTime() - retention.retentionDays * 86400000)
  const result = await Notification.deleteMany({ readAt: { $ne: null, $lt: cutoff }, createdAt: { $lt: cutoff } })
  return result.deletedCount || 0
}

module.exports = { publish, publishFromRealtime, mappedEvents, listForUser, safeNotification, cleanupOldRead, recipientIds, loadContext }
