const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

const { events, bellOnlyEvents, allowedPlaceholders } = require('../server/config/notificationEvents')
const service = require('../server/services/notificationService')
assert.deepEqual(service.mappedEvents('quote:updated', { status: 'quoted' }), ['quote_sent'])
assert.deepEqual(service.mappedEvents('referral:updated', { status: 'accepted' }), ['referral_accepted'])
assert.deepEqual(service.mappedEvents('duty:updated', { duty: { legIndex: 3, status: 'arrived_pickup' } }), ['leg3_arrived'])
assert.deepEqual(service.mappedEvents('booking:updated', { booking: { overallStatus: 'completed' } }), ['journey_completed'])
assert(Object.keys(events).length >= 33, 'expected the full notification event catalog')
assert([...bellOnlyEvents].every((key) => events[key]), 'bell-only events must be catalogued')
for (const event of Object.values(events)) for (const value of [event.title, event.body]) {
  for (const [, placeholder] of value.matchAll(/\{([^}]+)\}/g)) assert(allowedPlaceholders.has(placeholder), `unexpected template variable: ${placeholder}`)
}

const sample = service.safeNotification({ _id: 'n1', eventKey: 'booking_created', title: 'Request ready', body: 'Request A-1 is ready.', link: '/track/demo', bookingRef: 'A-1', bookingId: 'internal-booking-id', readAt: null, createdAt: new Date(), user: 'secret', phone: 'secret', tailNumber: 'secret', price: 100 })
const serialized = JSON.stringify(sample)
for (const forbidden of ['phone', 'email', 'tailNumber', 'position', 'pricing', 'price', 'bedCount', 'icuCount', 'onboarding', 'document', 'patient', 'internalId']) assert(!serialized.toLowerCase().includes(forbidden.toLowerCase()), `forbidden response data: ${forbidden}`)
assert(!Object.keys(sample).includes('bookingId'), 'API payloads must not expose internal booking IDs')

const controller = read('server/controllers/notificationController.js')
const routes = read('server/routes/notificationRoutes.js')
const model = read('server/models/Notification.js')
const realtime = read('server/services/realtimeService.js')
assert.match(controller, /user: req\.user\._id/)
assert.match(controller, /String\(booking\.rider\) !== String\(req\.user\._id\)/)
assert.match(controller, /readAt: null/)
assert.match(routes, /router\.get\('\/admin', requireRole\('admin'/)
assert.match(routes, /entry\.count > config\.perMinuteLimit/)
assert.match(model, /dedupeKey: \{ type: String, required: true, unique: true, immutable: true/)
assert.match(model, /createdAt: \{ type: Date, default: Date\.now, immutable: true/)
assert.match(realtime, /Promise\.resolve\(publisher\.publishFromRealtime\(event, payload\)\)\.catch\(\(\) => \{\}\)/)

for (const file of ['client/src/pages/DriverDashboard.jsx', 'client/src/pages/OperatorDashboard.jsx', 'client/src/pages/HospitalPortal.jsx', 'client/src/pages/MyBookingsPage.jsx', 'client/src/pages/AdminDashboard.jsx']) assert.match(read(file), /<NotificationBell\s*\/>/, `missing notification bell in ${file}`)
assert.match(read('client/src/pages/LiveTrackingPage.jsx'), /<JourneyUpdates bookingId=\{bookingId\}/)
assert.match(read('client/src/pages/AdminDashboard.jsx'), /<JourneyUpdates bookingId=\{updatesBookingId\} admin/)
assert.match(read('client/src/App.jsx'), /path="\/notifications"/)
assert.match(read('client/src/App.jsx'), /path="\/admin\/console\/notifications"/)

// The existing core booking/dispatch modules are only touched at the new event hooks.
const dispatch = read('server/services/dispatchService.js')
assert.match(dispatch, /emitToUser\(updated\.rider, 'booking:updated'/)
assert.match(dispatch, /emitToAdmins\('booking:updated'/)
assert.match(read('server/controllers/bookingController.js'), /notificationEventKey/)

async function verifyRateLimitAndCleanup() {
  const router = require('../server/routes/notificationRoutes')
  const limiter = router.stack[1].handle
  let passed = 0, blocked = 0
  const req = { user: { _id: `notify-test-${Date.now()}` } }
  const res = { status(code) { this.code = code; return this }, set() { return this }, json() { blocked += 1; return this } }
  for (let i = 0; i < 121; i += 1) limiter(req, res, () => { passed += 1 })
  assert.equal(passed, 120, '120 requests per minute should pass')
  assert.equal(blocked, 1, 'the next request should be rate limited')

  const Notification = require('../server/models/Notification')
  const priorDeleteMany = Notification.deleteMany
  let cleanupFilter
  Notification.deleteMany = async (filter) => { cleanupFilter = filter; return { deletedCount: 3 } }
  try {
    const removed = await service.cleanupOldRead(new Date('2026-01-01T00:00:00.000Z'))
    assert.equal(removed, 3)
    assert.equal(cleanupFilter.readAt.$ne, null, 'cleanup must preserve unread notifications')
    assert(cleanupFilter.readAt.$lt instanceof Date)
    assert(cleanupFilter.createdAt.$lt instanceof Date)
  } finally { Notification.deleteMany = priorDeleteMany }
}

async function verifyDeduplicationAndSuspendedRecipientSkip() {
  const Notification = require('../server/models/Notification')
  const User = require('../server/models/User')
  const priorCreate = Notification.create, priorFind = User.find, priorFindById = User.findById
  const inserted = new Set()
  const riderId = '507f1f77bcf86cd799439011'
  const adminId = '507f1f77bcf86cd799439012'
  const suspendedId = '507f1f77bcf86cd799439013'
  User.find = (query) => ({ select: () => ({ lean: async () => query.role === 'admin' ? [{ _id: adminId }] : [riderId, adminId, suspendedId].map((_id) => ({ _id })) }) })
  User.findById = (id) => ({ select: () => ({ lean: async () => ({ _id: id, role: id === adminId ? 'admin' : 'rider', suspended: id === suspendedId }) }) })
  Notification.create = async (row) => {
    if (inserted.has(row.dedupeKey)) { const error = new Error('duplicate'); error.code = 11000; throw error }
    inserted.add(row.dedupeKey)
    return { ...row, _id: `notif-${inserted.size}`, createdAt: new Date(), readAt: null }
  }
  try {
    const context = { bookingId: '507f1f77bcf86cd799439014', booking: { _id: '507f1f77bcf86cd799439014', reference: 'DEMO-1', rider: riderId }, duty: null, quote: null, referral: null, payload: { status: 'created' } }
    const first = await service.publish('booking_created', { context })
    const second = await service.publish('booking_created', { context })
    assert.equal(first.length, 2, 'only active rider and admin recipients should receive notifications')
    assert.equal(second.length, 0, 'the unique dedupe key should prevent duplicate notification rows')
    assert.equal(inserted.size, 2)
  } finally { Notification.create = priorCreate; User.find = priorFind; User.findById = priorFindById }
}

async function verifyPublisherFailureIsSafe() {
  const realtimePath = require.resolve('../server/services/realtimeService')
  const servicePath = require.resolve('../server/services/notificationService')
  require.cache[servicePath] = { id: servicePath, filename: servicePath, loaded: true, exports: { publishFromRealtime: async () => { throw new Error('simulated notification store failure') } } }
  delete require.cache[realtimePath]
  const safeRealtime = require(realtimePath)
  assert.doesNotThrow(() => safeRealtime.emitToUser('user-id', 'booking:updated', {}))
  await new Promise((resolve) => setImmediate(resolve))
  delete require.cache[realtimePath]
  delete require.cache[servicePath]
}

Promise.all([verifyPublisherFailureIsSafe(), verifyRateLimitAndCleanup(), verifyDeduplicationAndSuspendedRecipientSkip()]).then(() => {
  console.log(`Notification tests passed: ${Object.keys(events).length} event keys, ${bellOnlyEvents.size} bell-only keys.`)
}).catch((error) => { console.error(error); process.exitCode = 1 })
