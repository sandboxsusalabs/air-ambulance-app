const path = require('path');
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const assert = require('assert/strict');
const mongoose = require('../server/node_modules/mongoose');
const User = require('../server/models/User');
const Hospital = require('../server/models/Hospital');
const AirOperator = require('../server/models/AirOperator');
const Airport = require('../server/models/Airport');
const Fleet = require('../server/models/Fleet');
const Booking = require('../server/models/Booking');
const Duty = require('../server/models/Duty');
const PartnerOnboarding = require('../server/models/PartnerOnboarding');
const AdminAuditEvent = require('../server/models/AdminAuditEvent');
const { signToken } = require('../server/middleware/auth');

async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  process.env.JWT_SECRET ||= `admin-console-test-${Date.now()}`;
  await mongoose.connect(process.env.MONGO_URI);
  const tag = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const phone = `8${String(Date.now()).slice(-9)}`;
  const ids = { users: [], hospitals: [], operators: [], partners: [], airports: [], fleets: [], bookings: [], duties: [] }; let server;
  try {
    const [admin, rider, suspended] = await User.create([
      { phone: `${phone}1`, name: 'Console Admin', role: 'admin' },
      { phone: `${phone}2`, name: 'Console Rider', role: 'rider' },
      { phone: `${phone}3`, name: 'Suspension Target', role: 'rider' },
    ]); ids.users.push(admin._id, rider._id, suspended._id);
    const { app } = require('../server/index'); server = app.listen(0);
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, token, method = 'GET', body) => { const response = await fetch(`${base}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); let data = {}; try { data = await response.json(); } catch {} return { status: response.status, data }; };
    const adminToken = signToken(admin), riderToken = signToken(rider), staleToken = signToken(suspended);
    assert.ok([401, 403].includes((await request('/api/admin/console/users', riderToken)).status), 'non-admin must be rejected');
    assert.equal((await request('/api/admin/console/users', adminToken)).status, 200);
    const { userFromToken } = require('../server/middleware/auth'); assert.ok(await userFromToken(staleToken), 'user token is valid before suspension');
    assert.equal((await request(`/api/admin/console/users/${suspended._id}/suspend`, adminToken, 'PATCH', { reason: 'Security review' })).status, 200);
    assert.equal((await request('/api/admin/console/users', staleToken)).status, 401, 'existing user token stops working immediately');
    const otpBlocked = await request('/api/auth/verify-otp', null, 'POST', { phone: suspended.phone, otp: '123456', role: 'rider' });
    assert.equal(otpBlocked.status, 403); assert.match(otpBlocked.data.message, /suspended/i);
    const created = await request('/api/admin/console/users', adminToken, 'POST', { phone: `7${String(Date.now()).slice(-9)}`, name: 'Console Created Rider', role: 'rider' });
    assert.equal(created.status, 201); ids.users.push(created.data.user._id);
    const login = await request('/api/auth/verify-otp', null, 'POST', { phone: created.data.user.phone, otp: '123456', role: 'rider' });
    assert.equal(login.status, 200, 'an admin-created account can log in'); assert.ok(login.data.token);
    const noReason = await request(`/api/admin/console/users/${rider._id}/role`, adminToken, 'PATCH', { role: 'driver' }); assert.equal(noReason.status, 400);
    assert.equal((await request(`/api/admin/console/users/${rider._id}/role`, adminToken, 'PATCH', { role: 'driver', reason: 'Role verified' })).status, 200);
    assert.ok(await AdminAuditEvent.exists({ action: 'user.role', targetId: String(rider._id), reason: 'Role verified' }));

    const [otherAdmin] = await User.create([{ phone: `6${String(Date.now()).slice(-9)}`, name: 'Last Admin Guard', role: 'admin' }]); ids.users.push(otherAdmin._id);
    const UserCount = User.countDocuments; User.countDocuments = async function (...args) { if (args[0]?.role === 'admin') return 1; return UserCount.apply(this, args); };
    const controller = require('../server/controllers/adminConsoleController');
    let guardStatus = 200, guardBody; const res = { status(code) { guardStatus = code; return this; }, json(body) { guardBody = body; return this; } };
    await controller.userAction({ params: { id: String(otherAdmin._id), action: 'suspend' }, body: { reason: 'Test last admin guard' }, user: admin, ip: '127.0.0.1' }, res, (e) => { throw e; });
    User.countDocuments = UserCount; assert.equal(guardStatus, 409, guardBody?.message);

    const contactPhone = `5${String(Date.now()).slice(-9)}`;
    const invite = await request('/api/admin/console/partners', adminToken, 'POST', { type: 'operator', draftName: `Console Operator ${tag}`, city: 'Chennai', contactPerson: 'Operator Contact', contactPhone, reason: 'Partner invitation' });
    assert.equal(invite.status, 201); ids.partners.push(invite.data.partner._id);
    if (invite.data.partner.operator) ids.operators.push(invite.data.partner.operator);
    const inviteUser = await User.findOne({ phone: contactPhone }); if (inviteUser) ids.users.push(inviteUser._id);
    const partner = await PartnerOnboarding.findById(invite.data.partner._id);
    const deniedVerify = await request(`/api/admin/console/partners/${partner._id}/verify`, adminToken, 'PATCH', { reason: 'Try incomplete verification' }); assert.equal(deniedVerify.status, 409);
    const noAuditRoutes = await Promise.all(['GET', 'PATCH', 'DELETE'].map((method) => request('/api/admin/console/audit', adminToken, method, method === 'GET' ? undefined : { reason: 'must be read-only' })));
    assert.equal(noAuditRoutes[0].status, 200, 'audit viewer is read-only and available to admins');
    assert.ok(noAuditRoutes.slice(1).every((row) => row.status === 404), 'no audit edit or delete endpoint is mounted');
    assert.ok((await request(`/api/admin/console/partners/${partner._id}/suspend`, adminToken, 'PATCH', { reason: 'Pause operator onboarding' })).status === 200);
    const operatorId = (await PartnerOnboarding.findById(partner._id)).operator;
    const airport = await Airport.create({ name: 'Console Test Field (QZ1)', code: 'QZ1', city: 'Chennai', lat: 13, lng: 80 }); ids.airports.push(airport._id);
    const fleet = await Fleet.create({ tailNumber: `CT-${tag.slice(-8)}`, aircraftType: 'Test ambulance', model: 'Test model', baseAirport: airport._id, capacity: 2, cruiseSpeed: 400, pricePerKm: 100, operator: operatorId, status: 'available' }); ids.fleets.push(fleet._id);
    const booking = await Booking.create({ rider: rider._id, type: 'instant', mode: 'air', fleetId: fleet._id, totalCost: 100, patient: { name: 'Test patient', phone: '9876543210', condition: 'Test condition', attendants: 1, pickupTime: new Date(), emergencyLevel: 'urgent', lat: 13, lng: 80 }, journeyStages: [{ type: 'ground-pickup', origin: 'Test', destination: 'Field', distance: 1, time: 5, cost: 10 }, { type: 'air-transfer', origin: 'Field', destination: 'Hospital', distance: 10, time: 20, cost: 80 }, { type: 'ground-hospital', origin: 'Airport', destination: 'Hospital', distance: 1, time: 5, cost: 10 }] }); ids.bookings.push(booking._id);
    const duty = await Duty.create({ booking: booking._id, legIndex: 2, type: 'air', aircraft: fleet._id, pickup: { name: 'Test Field (QZ1)', lat: 13, lng: 80 }, drop: { name: 'Test destination', lat: 13.1, lng: 80.1 } }); ids.duties.push(duty._id);
    const dispatch = require('../server/services/dispatchService'); await dispatch.offerNext(duty._id);
    const dispatchResult = await Duty.findById(duty._id).lean(); assert.equal(dispatchResult.status, 'unassigned'); assert.equal(dispatchResult.offers.length, 0, 'suspended operator receives no new air duty offer');
    console.log('Admin Console test passed: access control, immediate suspension/token revocation, OTP block, account login, reasoned/audited role changes, last-admin guard, checklist verification, partner suspension filter, and append-only audit routing.');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (ids.partners.length) await PartnerOnboarding.deleteMany({ _id: { $in: ids.partners } });
    if (ids.duties.length) await Duty.deleteMany({ _id: { $in: ids.duties } });
    if (ids.bookings.length) await Booking.deleteMany({ _id: { $in: ids.bookings } });
    if (ids.fleets.length) await Fleet.deleteMany({ _id: { $in: ids.fleets } });
    if (ids.airports.length) await Airport.deleteMany({ _id: { $in: ids.airports } });
    if (ids.users.length) await User.deleteMany({ _id: { $in: ids.users } });
    if (ids.operators.length) await AirOperator.deleteMany({ _id: { $in: ids.operators } });
    if (ids.hospitals.length) await Hospital.deleteMany({ _id: { $in: ids.hospitals } });
    await mongoose.disconnect();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
