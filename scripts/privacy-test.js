const path = require('path');
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const assert = require('assert/strict'); const mongoose = require('../server/node_modules/mongoose');
const User = require('../server/models/User'); const Booking = require('../server/models/Booking'); const PrivacyRequest = require('../server/models/PrivacyRequest'); const LegalHold = require('../server/models/LegalHold'); const ConsentRecord = require('../server/models/ConsentRecord'); const AdminAuditEvent = require('../server/models/AdminAuditEvent'); const retention = require('../server/services/retentionService'); const { signToken } = require('../server/middleware/auth');
async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  process.env.JWT_SECRET ||= `privacy-test-${Date.now()}`;
  const dbUrl = new URL(process.env.MONGO_URI); dbUrl.pathname = `${dbUrl.pathname.replace(/\/$/, '')}_privacy_test`;
  await mongoose.connect(dbUrl.toString());
  const tag = `${Date.now()}-${Math.random().toString(16).slice(2)}`, users = [], bookings = [], requests = [], holds = []; let server;
  try {
    const [rider, other, heldRider, activeRider, admin] = await User.create([
      { phone: `7${String(Date.now()).slice(-9)}1`, name: `Privacy ${tag}`, role: 'rider' }, { phone: `7${String(Date.now()).slice(-9)}2`, name: `Other ${tag}`, role: 'rider' },
      { phone: `7${String(Date.now()).slice(-9)}3`, name: `Held ${tag}`, role: 'rider' }, { phone: `7${String(Date.now()).slice(-9)}4`, name: `Active ${tag}`, role: 'rider' },
      { phone: `7${String(Date.now()).slice(-9)}5`, name: 'Privacy Test Admin', role: 'admin' },
    ]); users.push(rider._id, other._id, heldRider._id, activeRider._id, admin._id);
    const makeBooking = async (user, status) => { const b = await Booking.create({ rider: user._id, type: 'instant', overallStatus: status, status: status === 'searching' ? 'requested' : status, mode: 'ground', patient: { name: `Patient ${tag}`, age: 42, phone: '9876543210', condition: `Private condition ${tag}`, attendants: 1, pickupTime: new Date(), emergencyLevel: 'urgent', lat: 13.12345, lng: 80.12345 }, hospitalSnapshot: { name: 'Demo Hospital', lat: 13.23456, lng: 80.23456 }, journeyStages: [{ type: 'ground-transfer', origin: 'Start', destination: 'Hospital', distance: 10, time: 25, cost: 12345 }], totalCost: 12345 }); bookings.push(b._id); await Booking.collection.updateOne({ _id: b._id }, { $set: { createdAt: new Date(Date.now() - 400 * 86400000) } }); return b; };
    const oldBooking = await makeBooking(rider, 'completed'); const heldBooking = await makeBooking(heldRider, 'completed'); await makeBooking(activeRider, 'searching'); const recentBooking = await Booking.create({ rider: other._id, type: 'instant', overallStatus: 'completed', status: 'completed', mode: 'ground', patient: { name: `Recent ${tag}`, age: 30, phone: '9123456789', condition: 'Recent test data', attendants: 1, pickupTime: new Date(), emergencyLevel: 'stable', lat: 12.34567, lng: 78.90123 }, hospitalSnapshot: { name: 'Demo', lat: 12.45678, lng: 78.91234 }, journeyStages: [{ type: 'ground-transfer', origin: 'Start', destination: 'Hospital', distance: 1, time: 2, cost: 500 }], totalCost: 500 }); bookings.push(recentBooking._id);
    const hold = await LegalHold.create({ booking: heldBooking._id, reason: 'Test hold', placedBy: admin._id }); holds.push(hold._id);
    await ConsentRecord.create({ sequence: Date.now(), user: rider._id, noticeVersions: { privacy: '1', terms: '1', disclaimer: '1' }, purposes: ['privacy', 'terms', 'disclaimer'], givenBy: 'patient', relationship: 'self', basis: 'consent', method: 'web', at: new Date(), previousHash: '', hash: `test-${tag}` });
    await AdminAuditEvent.create({ actor: admin._id, action: 'privacy-test.marker', targetType: 'test', targetId: tag, reason: 'test marker' });
    const baseConsentCount = await ConsentRecord.countDocuments(), baseAuditCount = await AdminAuditEvent.countDocuments();
    const beforeDry = await Booking.findById(oldBooking._id).lean(); const dry = await retention.run({ scopeBookingIds: [oldBooking._id, heldBooking._id, recentBooking._id] });
    assert.equal(dry.mode, 'dry_run'); assert.equal(dry.counts.booking_identity, 1); assert.equal(dry.counts.patient_summary, 1); assert.equal(dry.counts.locations, 1);
    assert.equal((await Booking.findById(oldBooking._id).lean()).patient.phone, beforeDry.patient.phone, 'dry run must not change records');
    const applied = await retention.run({ apply: true, scopeBookingIds: [oldBooking._id, heldBooking._id, recentBooking._id], reason: 'Test retention run', actor: admin._id });
    assert.equal(applied.counts.booking_identity, 1, 'held booking is excluded');
    const scrubbed = await Booking.findById(oldBooking._id).lean(); assert.equal(scrubbed.patient.name, 'Removed'); assert.equal(scrubbed.patient.phone, 'Removed'); assert.equal(scrubbed.patient.condition, 'Removed'); assert.equal(scrubbed.totalCost, 12345); assert.equal(scrubbed.overallStatus, 'completed');
    assert.equal((await Booking.findById(heldBooking._id).lean()).patient.phone, '9876543210', 'legal hold protects records');
    assert.equal((await Booking.findById(recentBooking._id).lean()).patient.phone, '9123456789', 'records inside the retention period remain unchanged');
    assert.equal(await ConsentRecord.countDocuments(), baseConsentCount, 'consent records are never mutated'); assert.equal(await AdminAuditEvent.countDocuments(), baseAuditCount, 'retention service does not mutate audit logs');
    const { app } = require('../server/index'); server = app.listen(0); await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); }); const base = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, token, method = 'GET', body) => { const response = await fetch(`${base}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: response.status, data: await response.json() }; };
    const riderToken = signToken(rider), otherToken = signToken(other), adminToken = signToken(admin);
    const exportOwn = await request('/api/privacy/export', riderToken); assert.equal(exportOwn.status, 200); assert.ok(exportOwn.data.bookings.some((b) => String(b._id) === String(oldBooking._id))); assert.equal(JSON.stringify(exportOwn.data).includes(`Other ${tag}`), false, 'rider export contains only their own records'); const exportAudit = await AdminAuditEvent.findOne({ action: 'privacy.export' }).lean(); assert.ok(exportAudit); assert.equal(JSON.stringify(exportAudit.after).includes(`Patient ${tag}`), false, 'export audit stores counts but no exported data');
    assert.ok([401,403].includes((await request('/api/admin/privacy/inventory', riderToken)).status));
    const create = async (user, type) => { const result = await request('/api/privacy/requests', signToken(user), 'POST', { type, details: `Please process ${type} request` }); assert.equal(result.status, 201, result.data.message); requests.push(result.data.request._id); return result.data.request; };
    const heldRequest = await create(heldRider, 'erasure'); const heldResult = await request(`/api/admin/privacy/requests/${heldRequest._id}/complete`, adminToken, 'PATCH', { reason: 'Approve erasure' }); assert.equal(heldResult.status, 409); assert.match(heldResult.data.message, /legal hold/i);
    const activeRequest = await create(activeRider, 'erasure'); const activeResult = await request(`/api/admin/privacy/requests/${activeRequest._id}/complete`, adminToken, 'PATCH', { reason: 'Approve erasure' }); assert.equal(activeResult.status, 409); assert.match(activeResult.data.message, /active mission/i);
    const eraseRequest = await create(rider, 'erasure'); const eraseResult = await request(`/api/admin/privacy/requests/${eraseRequest._id}/complete`, adminToken, 'PATCH', { reason: 'Approved after retention period' }); assert.equal(eraseResult.status, 200, eraseResult.data.message); assert.equal(eraseResult.data.erasure.amountsAndStatusesKept, true);
    const erased = await User.findById(rider._id).lean(); assert.equal(erased.name, 'Removed'); assert.match(erased.phone, /^removed-/); const stillKept = await Booking.findById(oldBooking._id).lean(); assert.equal(stillKept.totalCost, 12345); assert.equal(stillKept.overallStatus, 'completed');
    assert.ok([401, 403].includes((await request('/api/admin/privacy/retention', otherToken)).status));
    console.log('Privacy test passed: dry-run reporting, scoped retention anonymisation, hold and active-mission protections, erasure, retained amounts/statuses, own-data export and admin access controls.');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (requests.length) await PrivacyRequest.deleteMany({ _id: { $in: requests } }); if (holds.length) await LegalHold.deleteMany({ _id: { $in: holds } }); if (bookings.length) await Booking.deleteMany({ _id: { $in: bookings } }); if (users.length) await User.deleteMany({ _id: { $in: users } });
    await mongoose.disconnect();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
