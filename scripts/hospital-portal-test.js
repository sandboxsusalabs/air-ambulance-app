const path = require('path');
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const assert = require('assert/strict');
const mongoose = require('../server/node_modules/mongoose');
const User = require('../server/models/User');
const Hospital = require('../server/models/Hospital');
const HospitalAccount = require('../server/models/HospitalAccount');
const HospitalProfile = require('../server/models/HospitalProfile');
const HospitalCapacity = require('../server/models/HospitalCapacity');
const HospitalPortalAudit = require('../server/models/HospitalPortalAudit');
const { signToken } = require('../server/middleware/auth');

async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  process.env.JWT_SECRET ||= `hospital-portal-test-${Date.now()}`;
  await mongoose.connect(process.env.MONGO_URI);
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const phoneBase = `8${String(Date.now()).slice(-9)}`;
  const created = { users: [], hospitals: [], accounts: [], profiles: [], capacities: [] };
  let server;
  try {
    const [hospitalA, hospitalB, hospitalC] = await Hospital.create([
      { name: `Portal Test Hospital A ${suffix}`, city: 'Chennai', state: 'Tamil Nadu', address: 'Test A', lat: 13, lng: 80 },
      { name: `Portal Test Hospital B ${suffix}`, city: 'Mumbai', state: 'Maharashtra', address: 'Test B', lat: 19, lng: 72 },
      { name: `Portal Test Hospital C ${suffix}`, city: 'Delhi', state: 'Delhi', address: 'Test C', lat: 28, lng: 77 },
    ]);
    created.hospitals.push(hospitalA._id, hospitalB._id, hospitalC._id);
    const [hospitalUserA, hospitalUserB, admin, rider, operator] = await User.create([
      { phone: `${phoneBase}1`, role: 'hospital', name: 'Hospital A' }, { phone: `${phoneBase}2`, role: 'hospital', name: 'Hospital B' },
      { phone: `${phoneBase}3`, role: 'admin', name: 'Admin' }, { phone: `${phoneBase}4`, role: 'rider', name: 'Rider' }, { phone: `${phoneBase}5`, role: 'operator', name: 'Operator' },
    ]);
    created.users.push(hospitalUserA._id, hospitalUserB._id, admin._id, rider._id, operator._id);
    const accounts = await HospitalAccount.create([
      { user: hospitalUserA._id, hospital: hospitalA._id, roleInOrg: 'admin' }, { user: hospitalUserB._id, hospital: hospitalB._id, roleInOrg: 'admin' },
    ]);
    created.accounts.push(...accounts.map((row) => row._id));
    const profiles = await HospitalProfile.create([
      { hospital: hospitalA._id, legalName: 'Original A', verificationStatus: 'pending' }, { hospital: hospitalB._id, legalName: 'Protected B', verificationStatus: 'pending' },
    ]);
    created.profiles.push(...profiles.map((row) => row._id));
    const [freshCapacity, staleCapacity] = await HospitalCapacity.create([
      { hospital: hospitalA._id, generalBeds: 11, icuBeds: 4, ventilatorBeds: 2, notes: 'internal-note', updatedBy: hospitalUserA._id, updatedAt: new Date(), validUntil: new Date(Date.now() + 3600000) },
      { hospital: hospitalB._id, generalBeds: 99, icuBeds: 22, ventilatorBeds: 12, notes: 'stale-secret', updatedBy: hospitalUserB._id, updatedAt: new Date(Date.now() - 8 * 3600000), validUntil: new Date(Date.now() - 3600000) },
    ]);
    created.capacities.push(freshCapacity._id, staleCapacity._id);

    const { app } = require('../server/index');
    server = app.listen(0);
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const tokens = Object.fromEntries([hospitalUserA, hospitalUserB, admin, rider, operator].map((user) => [user.role === 'hospital' ? String(user._id) : user.role, signToken(user)]));
    const request = async (url, token, method = 'GET', body) => {
      const response = await fetch(`${base}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, data: await response.json() };
    };

    const demoUser = await User.findOne({ phone: '9000000005', role: 'hospital' });
    assert.ok(demoUser, 'run npm run seed:hospital before this test to provision demo login 9000000005');
    assert.ok(await HospitalAccount.exists({ user: demoUser._id, active: true }));
    const otpLogin = async (phone) => {
      assert.equal((await request('/api/auth/request-otp', null, 'POST', { phone, role: 'hospital' })).status, 200);
      return request('/api/auth/verify-otp', null, 'POST', { phone, role: 'hospital', otp: '123456' });
    };
    assert.equal((await otpLogin('9000000005')).status, 200, 'seeded demo user can log in');
    const unknownLogin = await otpLogin(`7${String(Date.now()).slice(-9)}`);
    assert.equal(unknownLogin.status, 403);
    assert.equal(unknownLogin.data.message, 'No hospital account found for this number. Please ask your administrator to create one.');

    const dashboard = await request('/api/hospital/dashboard', tokens[String(hospitalUserA._id)]);
    assert.equal(dashboard.status, 200); assert.equal(dashboard.data.hospital._id, String(hospitalA._id));
    const crossRead = await request(`/api/hospital/profile/${hospitalB._id}`, tokens[String(hospitalUserA._id)]);
    assert.equal(crossRead.status, 404, 'hospital account cannot read another hospital by changing an object id');
    const update = await request('/api/hospital/profile', tokens[String(hospitalUserA._id)], 'PUT', { legalName: 'Updated A', hospital: String(hospitalB._id), verificationStatus: 'verified' });
    assert.equal(update.status, 200); assert.equal(update.data.profile.legalName, 'Updated A'); assert.equal(update.data.profile.verificationStatus, 'pending');
    assert.equal((await HospitalProfile.findById(profiles[1]._id).lean()).legalName, 'Protected B', 'another tenant profile remains unchanged');
    const hospitalVerify = await request(`/api/admin/hospitals/${hospitalA._id}/verification`, tokens[String(hospitalUserA._id)], 'PATCH', { status: 'verified' });
    assert.equal(hospitalVerify.status, 403, 'hospital users cannot verify profiles');
    const adminVerify = await request(`/api/admin/hospitals/${hospitalA._id}/verification`, tokens.admin, 'PATCH', { status: 'verified' });
    assert.equal(adminVerify.status, 200); assert.equal(adminVerify.data.profile.verificationStatus, 'verified'); assert.equal(String(adminVerify.data.profile.verifiedBy), String(admin._id));
    const newPhone = `${phoneBase}6`;
    const createdAccount = await request('/api/admin/hospitals', tokens.admin, 'POST', { phone: newPhone, staffName: 'Created Hospital Staff', hospitalId: String(hospitalC._id), roleInOrg: 'staff' });
    assert.equal(createdAccount.status, 201);
    const newUser = await User.findOne({ phone: newPhone });
    created.users.push(newUser._id); created.accounts.push(createdAccount.data.account._id);
    const createdProfile = await HospitalProfile.findOne({ hospital: hospitalC._id }).lean();
    assert.equal(createdProfile.verificationStatus, 'pending'); created.profiles.push(createdProfile._id);
    const emptyCapacity = await HospitalCapacity.findOne({ hospital: hospitalC._id }).lean();
    assert.ok(emptyCapacity); assert.equal(emptyCapacity.generalBeds, 0); created.capacities.push(emptyCapacity._id);
    assert.ok(await HospitalPortalAudit.exists({ actor: admin._id, action: 'account_created', user: newUser._id, hospital: hospitalC._id }));
    assert.equal((await otpLogin(newPhone)).status, 200, 'admin-created hospital account can log in');
    assert.equal((await request(`/api/admin/hospitals/${createdAccount.data.account._id}/active`, tokens.admin, 'PATCH', { active: false })).status, 200);
    assert.notEqual((await otpLogin(newPhone)).status, 200, 'suspended hospital account cannot log in');
    assert.equal((await request(`/api/admin/hospitals/${createdAccount.data.account._id}/active`, tokens.admin, 'PATCH', { active: true })).status, 200);
    const stalePublic = await request(`/api/hospitals/${hospitalB._id}/capacity`);
    assert.equal(stalePublic.status, 200); assert.equal(stalePublic.data.status, 'unknown'); assert.equal(stalePublic.data.generalBeds, null);
    const freshPublic = await request(`/api/hospitals/${hospitalA._id}/capacity`);
    assert.deepEqual(Object.keys(freshPublic.data).sort(), ['generalBeds', 'icuBeds', 'lastUpdatedAt', 'status', 'ventilatorBeds'].sort());
    assert.equal(freshPublic.data.generalBeds, 11); assert.equal(freshPublic.data.status, 'fresh');
    const protectedEndpoints = [
      ['/api/hospital/dashboard', 'GET'], ['/api/hospital/profile', 'GET'], ['/api/hospital/profile', 'PUT'],
      ['/api/hospital/capacity', 'GET'], ['/api/hospital/capacity', 'POST'], ['/api/hospital/alerts', 'GET'],
    ];
    for (const token of [tokens.rider, tokens.operator]) for (const [endpoint, method] of protectedEndpoints) {
      assert.equal((await request(endpoint, token, method, method === 'GET' ? undefined : {})).status, 403, `${method} ${endpoint} rejects rider/operator`);
    }
    console.log('Hospital portal checks passed: seeded demo login, unknown-phone message, admin account creation and login, suspend/reactivate, tenant isolation, verification, capacity privacy, and role access.');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (created.capacities.length) await HospitalCapacity.deleteMany({ _id: { $in: created.capacities } });
    if (created.hospitals.length) await HospitalPortalAudit.deleteMany({ hospital: { $in: created.hospitals } });
    if (created.profiles.length) await HospitalProfile.deleteMany({ _id: { $in: created.profiles } });
    if (created.accounts.length) await HospitalAccount.deleteMany({ _id: { $in: created.accounts } });
    if (created.users.length) await User.deleteMany({ _id: { $in: created.users } });
    if (created.hospitals.length) await Hospital.deleteMany({ _id: { $in: created.hospitals } });
    await mongoose.disconnect();
  }
}

run().catch((error) => { console.error(`Hospital portal test failed: ${error.stack || error.message}`); process.exitCode = 1; });
