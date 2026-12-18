const assert = require('node:assert/strict');
const path = require('node:path');
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const mongoose = require('../server/node_modules/mongoose');
const { calculateFare } = require('../server/services/fareCalculation');
const { customerFareView } = require('../server/utils/fareViews');
const { nextRuleVersion, validateOverrideInput } = require('../server/services/fareService');

const baseUrl = (process.env.FARE_TEST_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '');

async function request(pathname, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}

async function authenticate(role, phone) {
  const result = await request('/api/auth/verify-otp', { method: 'POST', body: { role, phone, otp: '123456' } });
  assert.equal(result.status, 200, `${role} demo login failed: ${JSON.stringify(result.data)}`);
  return result.data.token;
}

async function httpChecks() {
  const riderToken = await authenticate('rider', '9000000001');
  const adminToken = await authenticate('admin', '9000000004');
  const suffix = Date.now();
  const ruleBody = { name: `Fare Engine HTTP Test ${suffix}`, aeromedFixedShare: 12345 };

  const noTokenRules = await request('/api/admin/pricing-rules');
  assert.equal(noTokenRules.status, 401, 'pricing rules should reject requests without a token');
  const riderRules = await request('/api/admin/pricing-rules', { token: riderToken });
  assert.equal(riderRules.status, 403, 'pricing rules should reject rider tokens');

  const createdV1 = await request('/api/admin/pricing-rules', { method: 'POST', token: adminToken, body: ruleBody });
  assert.equal(createdV1.status, 201, `admin could not create pricing rule: ${JSON.stringify(createdV1.data)}`);
  const createdV2 = await request('/api/admin/pricing-rules', { method: 'POST', token: adminToken, body: { ...ruleBody, aeromedFixedShare: 23456 } });
  assert.equal(createdV2.status, 201, `admin could not create rule version: ${JSON.stringify(createdV2.data)}`);
  assert.equal(createdV2.data.version, createdV1.data.version + 1);
  const rules = await request('/api/admin/pricing-rules', { token: adminToken });
  assert.equal(rules.status, 200);
  assert.equal(rules.data.find((rule) => rule._id === createdV1.data._id)?.active, false, 'the previous rule version must be inactive');
  assert.equal(rules.data.find((rule) => rule._id === createdV2.data._id)?.active, true, 'the new rule version must be active');

  const deactivated = await request(`/api/admin/pricing-rules/${createdV2.data._id}`, { method: 'PATCH', token: adminToken });
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.data.active, false);

  const estimate = await request('/api/fare/estimate', { method: 'POST', body: {
    distanceKm: 300, flightHours: 1, category: 'Basic Air Ambulance', fromAirport: 'TST', toAirport: 'HTTP',
    addOns: [{ key: 'pickup_ground_ambulance' }],
  } });
  assert.equal(estimate.status, 201, `public estimate failed: ${JSON.stringify(estimate.data)}`);
  const estimateJson = JSON.stringify(estimate.data);
  assert.equal(Object.hasOwn(estimate.data, 'operatorCharge'), false);
  assert.equal(Object.hasOwn(estimate.data, 'aeromedShare'), false);
  assert.equal(estimateJson.includes('operatorCharge'), false);
  assert.equal(estimateJson.includes('aeromedShare'), false);

  assert.ok(process.env.MONGO_URI, 'MONGO_URI is required to verify admin fare lookup and override against the created HTTP fare record');
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const FareRecord = require('../server/models/FareRecord');
    const fare = await FareRecord.findOne({ 'inputs.route.fromAirport': 'TST', 'inputs.route.toAirport': 'HTTP' }).sort({ createdAt: -1 }).lean();
    assert.ok(fare, 'public estimate should persist a fare record');
    const farePath = `/api/admin/fare/${fare._id}`;
    const adminFare = await request(farePath, { token: adminToken });
    assert.equal(adminFare.status, 200, `admin fare lookup failed: ${JSON.stringify(adminFare.data)}`);
    assert.equal(typeof adminFare.data.operatorCharge, 'number');

    const missingReason = await request(`${farePath}/override`, { method: 'POST', token: adminToken, body: { newTotal: fare.customerTotal + 1, reason: '', approverName: 'Finance QA' } });
    assert.equal(missingReason.status, 400, 'override without reason should be rejected');
    const override = await request(`${farePath}/override`, { method: 'POST', token: adminToken, body: { newTotal: fare.customerTotal + 1, reason: 'Fare endpoint integration check', approverName: 'Finance QA' } });
    assert.equal(override.status, 200, `admin override failed: ${JSON.stringify(override.data)}`);
    assert.equal(override.data.overrides.at(-1).approver, 'Finance QA');

    for (const [method, pathname, body] of [
      ['GET', '/api/admin/pricing-rules'],
      ['POST', '/api/admin/pricing-rules', ruleBody],
      ['PATCH', `/api/admin/pricing-rules/${createdV1.data._id}`],
      ['GET', farePath],
      ['POST', `${farePath}/override`, { newTotal: fare.customerTotal, reason: 'Access check', approverName: 'Finance QA' }],
    ]) {
      const noToken = await request(pathname, { method, body });
      assert.equal(noToken.status, 401, `${method} ${pathname} should reject no token`);
      const riderDenied = await request(pathname, { method, token: riderToken, body });
      assert.equal(riderDenied.status, 403, `${method} ${pathname} should reject rider token`);
    }
  } finally {
    await mongoose.disconnect();
  }
  console.log('Fare HTTP checks passed: public privacy-safe estimate, admin list/create/version/deactivate/lookup/override, and 401/403 authorization.');
}

const bandRules = [
  { name: '0-500', min: 0, max: 500, aeromedFixedShare: 15000 },
  { name: '500-1500', min: 500, max: 1500, aeromedFixedShare: 25000 },
  { name: '1500+', min: 1500, aeromedFixedShare: 40000 },
];
for (const [distanceKm, share] of [[300, 15000], [900, 25000], [1800, 40000]]) {
  const rule = bandRules.find((item) => distanceKm >= item.min && (item.max == null || distanceKm < item.max));
  const result = calculateFare({ aircraftPricePerKm: 280, distanceKm, flightHours: distanceKm / 450, rule, addOns: [] });
  assert.equal(result.aeromedShare, share);
  assert.equal(result.customerTotal, result.customerAirFare + result.taxes.total);
}
const sample = calculateFare({ aircraftPricePerKm: 280, distanceKm: 300, flightHours: 1, rule: bandRules[0], addOns: [{ key: 'pickup_ground_ambulance', price: 1000 }] });
const view = customerFareView({ ...sample, createdAt: new Date(), status: 'estimate' });
assert.equal(Object.hasOwn(view, 'operatorCharge'), false);
assert.equal(Object.hasOwn(view, 'aeromedShare'), false);
assert.equal(JSON.stringify(view).includes('operatorCharge'), false);
assert.equal(JSON.stringify(view).includes('aeromedShare'), false);
assert.equal(nextRuleVersion(1), 2, 'a rule update creates a new version');
assert.equal(validateOverrideInput({ newTotal: 100, reason: '', approverName: 'Finance' }), false, 'override without a reason is rejected');
assert.equal(validateOverrideInput({ newTotal: 100, reason: 'Approved correction', approverName: 'Finance' }), true);
console.log('Fare calculation checks passed: customer privacy, three distance samples, versioning, and override validation.');
httpChecks().catch((error) => { console.error(error); process.exitCode = 1; });
