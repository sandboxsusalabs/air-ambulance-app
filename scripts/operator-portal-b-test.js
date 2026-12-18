/* OPS-004 feasibility checklist integration checks. Requires the API and demo accounts. */
const assert = require('node:assert/strict');
const path = require('node:path');
const base = process.env.API_URL || 'http://localhost:5000/api';
async function request(url, token, options = {}) {
  const response = await fetch(`${base}${url}`, { ...options, headers: { ...(options.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const body = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
  return { response, body };
}
async function login(phone, role, extra = {}) {
  await request('/auth/request-otp', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, role }) });
  const result = await request('/auth/verify-otp', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, otp: '123456', role, ...extra }) });
  assert.ok(result.response.ok, `demo ${role} login: ${result.body?.message || result.response.status}`);
  return result.body.token || result.body.accessToken;
}
async function run() {
  require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env'), quiet: true });
  const mongoose = require('../server/node_modules/mongoose'); await mongoose.connect(process.env.MONGO_URI);
  const User = require('../server/models/User'); const AirOperator = require('../server/models/AirOperator'); const Airport = require('../server/models/Airport');
  const Fleet = require('../server/models/Fleet'); const Booking = require('../server/models/Booking'); const Duty = require('../server/models/Duty');
  const Check = require('../server/models/FeasibilityCheck'); const Template = require('../server/models/FeasibilityTemplate'); const Setting = require('../server/models/Setting'); const Audit = require('../server/models/AdminAuditEvent');
  const dispatch = require('../server/services/dispatchService'); const feasibility = require('../server/services/feasibilityService'); const settings = require('../server/services/settingService');
  const riderToken = await login('9000000001', 'rider'); const operatorToken = await login('9000000003', 'operator'); const adminToken = await login('9000000004', 'admin');
  const airportsResult = await request('/airports'); assert.ok(airportsResult.response.ok && airportsResult.body.airports?.length, 'seeded airports are available');
  const operatorMe = await request('/auth/me', operatorToken); const riderMe = await request('/auth/me', riderToken);
  const operatorUser = await User.findById(operatorMe.body.user._id); const operator = await AirOperator.findOne({ users: operatorUser._id });
  const otherToken = await login(`91${Date.now().toString().slice(-10)}`, 'operator', { name: 'OPS test operator', companyName: `OPS Test ${Date.now()}`, baseAirportId: airportsResult.body.airports[0]._id });
  const otherMe = await request('/auth/me', otherToken); const otherUser = await User.findById(otherMe.body.user._id); const otherOperator = await AirOperator.findOne({ users: otherUser._id });
  const fleet = await Fleet.findOne({ operator: operator._id, status: 'available', 'pilots.status': 'available' });
  assert.ok(fleet, 'demo operator has an available fleet and pilot');
  const pilot = fleet.pilots.find((item) => item.status === 'available'); const originalFleet = fleet.toObject();
  const airport = await Airport.findById(airportsResult.body.airports[0]._id);
  const booking = await Booking.create({ rider: riderMe.body.user._id, missionType: 'scene_to_hospital', patient: { name: 'OPS test patient', age: 40, gender: 'unspecified', phone: '919900000001', condition: 'test', attendants: 1, pickupTime: new Date(), emergencyLevel: 'stable', lat: airport.lat, lng: airport.lng }, mode: 'air', type: 'instant', fleetId: fleet._id, hospitalSnapshot: { name: 'Test hospital', lat: airport.lat, lng: airport.lng }, journeyStages: [{ type: 'ground-pickup', origin: 'Pickup', destination: 'Airport', distance: 1, time: 5, cost: 100 }, { type: 'air-transfer', origin: 'Airport', destination: 'Hospital', distance: 20, time: 15, cost: 1000 }, { type: 'ground-hospital', origin: 'Airport', destination: 'Hospital', distance: 1, time: 5, cost: 100 }], totalCost: 1200 });
  const duty = await Duty.create({ booking: booking._id, legIndex: 2, type: 'air', pickup: { name: `${airport.name} (${airport.code})`, lat: airport.lat, lng: airport.lng }, drop: { name: 'Test hospital', lat: airport.lat, lng: airport.lng }, aircraft: fleet._id, status: 'offered', offers: [{ to: operator._id, kind: 'operator', aircraft: fleet._id, offeredAt: new Date(), expiresAt: new Date(Date.now() + 60000), outcome: 'pending' }] });
  const setting = await Setting.findOne({ key: 'FEASIBILITY_GATE' }).lean();
  const seededTemplates = require('../server/config/feasibility').variants;
  for (const variant of seededTemplates) if (!await Template.exists({ name: variant.name, missionType: variant.missionType, operator: null, version: 1 })) await Template.create({ ...variant, operator: null, version: 1, active: true, reason: 'OPS-004 test seed' });
  let testTemplateName = '';
  try {
  
    const accepted = await dispatch.acceptOperator(duty._id, operatorUser, { aircraftId: fleet._id, pilotId: pilot._id }); assert.ok(accepted.duty, 'air duty acceptance succeeds');
    let check; for (let i = 0; i < 20 && !check; i += 1) { check = await Check.findOne({ booking: booking._id, airDuty: duty._id }); if (!check) await new Promise((resolve) => setTimeout(resolve, 50)); }
    assert.ok(check, 'acceptance creates checklist asynchronously'); const originalTemplate = await Template.findById(check.template).lean();
    assert.equal(originalTemplate.missionType, 'scene_to_hospital'); assert.equal(check.templateVersion, originalTemplate.version); assert.ok(originalTemplate.items.some((item) => item.key === 'landing_suitability'));
    const own = await request(`/feasibility/operator/booking/${booking._id}`, operatorToken); assert.equal(own.response.status, 200); assert.equal(own.body.check.items.length, originalTemplate.items.length);
    assert.equal((await request(`/feasibility/operator/booking/${booking._id}`, otherToken)).response.status, 404, 'other operator cannot read checklist');
    const itemUrl = (item) => `/feasibility/operator/checks/${check._id}/items/${item.key}`;
    const firstRequired = originalTemplate.items.find((item) => item.required); const json = (body) => ({ method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await request(itemUrl(firstRequired), otherToken, json({ state: 'pass' }))).response.status, 404, 'other operator cannot write checklist');
    assert.equal((await request(`/feasibility/operator/checks/${check._id}/decision`, operatorToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ overall: 'cleared' }) })).response.status, 409, 'pending required items prevent clearance');
    await request(itemUrl(firstRequired), operatorToken, json({ state: 'fail', note: 'Weather not suitable' }));
    assert.equal((await request(`/feasibility/operator/checks/${check._id}/decision`, operatorToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ overall: 'cleared' }) })).response.status, 409, 'failed required items prevent clearance');
    assert.equal((await request(`/feasibility/operator/checks/${check._id}/decision`, operatorToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ overall: 'not_cleared' }) })).response.status, 400, 'not cleared requires decision note');
    const emitted = []; require('../server/services/realtimeService').setIo({ to: (room) => ({ emit: (event, payload) => emitted.push({ room: String(room), event, payload }) }) });
    const refused = await feasibility.decide(check._id, operatorUser, 'not_cleared', 'Weather requires review'); assert.equal(refused.check.overall, 'not_cleared');
    assert.ok(emitted.some((event) => event.room === 'role:admin' && event.event === 'feasibility:not_cleared'), 'not cleared emits admin alert');
    const riderStatus = await request(`/feasibility/rider/${booking._id}/status`, riderToken); assert.equal(riderStatus.body.message, 'The operator is reviewing operational feasibility. We will update you.');
    assert.doesNotMatch(JSON.stringify(riderStatus.body), /weather|patient|phone/i, 'rider only receives neutral status');
    assert.equal((await request(`/feasibility/rider/${booking._id}/status`, otherToken)).response.status, 403, 'non-owner rider cannot read status');
    for (const item of originalTemplate.items) await request(itemUrl(item), operatorToken, json({ state: 'pass', note: '' }));
    const cleared = await request(`/feasibility/operator/checks/${check._id}/decision`, operatorToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ overall: 'cleared' }) }); assert.equal(cleared.response.status, 200); assert.ok(await Duty.exists({ _id: duty._id, 'timeline.status': 'feasibility_cleared' }), 'clearance adds mission timeline entry');
    const oldGate = setting?.value ?? null; const gateRow = setting || await Setting.create({ key: 'FEASIBILITY_GATE', value: 'false', type: 'text' });
    await Setting.updateOne({ _id: gateRow._id }, { $set: { value: 'false' } }); settings.clearSettingCache('FEASIBILITY_GATE');
    const departedWithoutGate = await dispatch.updateDutyStatus(duty._id, operatorUser, 'en_route_to_pickup'); assert.ok(departedWithoutGate.duty, 'gate off leaves Departed transition available');
    await Duty.updateOne({ _id: duty._id }, { $set: { status: 'patient_onboard' } });
    await Setting.updateOne({ _id: gateRow._id }, { $set: { value: 'true' } }); settings.clearSettingCache('FEASIBILITY_GATE');
    const inFlight = await dispatch.updateDutyStatus(duty._id, operatorUser, 'in_transit'); assert.ok(inFlight.duty, 'gate on allows In flight after clearance');
    const secondDuty = await Duty.create({ booking: booking._id, legIndex: 2, type: 'air', pickup: duty.pickup, drop: duty.drop, aircraft: fleet._id, status: 'accepted', assignedTo: { kind: 'operator', ref: operator._id } });
    assert.equal((await dispatch.updateDutyStatus(secondDuty._id, operatorUser, 'en_route_to_pickup')).status, 409, 'gate on blocks Departed until cleared');
    const secondCheck = await Check.create({ booking: booking._id, airDuty: secondDuty._id, operator: operator._id, template: originalTemplate._id, templateVersion: originalTemplate.version, disclaimer: check.disclaimer, items: originalTemplate.items.map((item) => ({ key: item.key, state: 'pending' })) });
    assert.equal((await dispatch.updateDutyStatus(secondDuty._id, operatorUser, 'en_route_to_pickup')).status, 409, 'pending checklist blocks status');
    await Check.updateOne({ _id: secondCheck._id }, { $set: { overall: 'cleared' } });
    assert.ok((await dispatch.updateDutyStatus(secondDuty._id, operatorUser, 'en_route_to_pickup')).duty, 'cleared checklist releases gate');
    const admin = await request('/feasibility/admin', adminToken); assert.equal(admin.response.status, 200);
    testTemplateName = `OPS test version ${Date.now()}`; const versionPayload = { name: testTemplateName, missionType: 'all', items: originalTemplate.items.map((item) => ({ ...item, helpText: item.helpText || '' })), reason: 'OPS-004 versioning test' };
    const versionOne = await request('/feasibility/admin/templates', adminToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(versionPayload) }); assert.equal(versionOne.response.status, 201); const oldTemplateId = versionOne.body.template._id;
    const versionTwo = await request('/feasibility/admin/templates', adminToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...versionPayload, items: versionPayload.items.map((item, index) => index ? item : { ...item, label: `${item.label} revised` }), reason: 'OPS-004 second version' }) }); assert.equal(versionTwo.response.status, 201); assert.equal(versionTwo.body.template.version, 2);
    assert.equal((await Template.findById(oldTemplateId).lean()).items[0].label, versionPayload.items[0].label, 'new version leaves old template unchanged');
    assert.ok(await Audit.exists({ targetType: 'FeasibilityTemplate', targetId: String(versionTwo.body.template._id), action: 'feasibility_template.create_version' }), 'template version change is audited');
    const priorTimeline = (await Check.findById(check._id).lean()).timeline.length; await assert.rejects(Check.updateOne({ _id: check._id }, { $set: { 'timeline.0.action': 'tampered' } }), /append-only/);
    assert.equal((await Check.findById(check._id).lean()).timeline.length, priorTimeline, 'checklist history rejects edits');
    assert.equal((await request('/bookings/mine', riderToken)).response.status, 200); assert.equal((await request('/quotes/mine', riderToken)).response.status, 200); assert.equal((await request('/referrals/admin', adminToken)).response.status, 200); assert.equal((await request('/operator/duties/pending', operatorToken)).response.status, 200, 'existing dispatch ring endpoint remains available');
    assert.ok(priorTimeline > 0);
    console.log('OPS-004 integration checks passed: template selection/version, acceptance hook, required decisions, neutral rider status, ownership, admin alert, mission timeline, gate off/on and existing booking/quote/referral/ring routes.');
  } finally {
    if (setting) await Setting.replaceOne({ _id: setting._id }, setting); else await Setting.deleteOne({ key: 'FEASIBILITY_GATE' }); settings.clearSettingCache('FEASIBILITY_GATE');
    await Check.collection.deleteMany({ booking: booking._id }); await Duty.deleteMany({ booking: booking._id }); await Booking.deleteOne({ _id: booking._id }); if (testTemplateName) await Template.collection.deleteMany({ name: testTemplateName });
    await Fleet.replaceOne({ _id: originalFleet._id }, originalFleet); await Fleet.deleteMany({ operator: otherOperator._id }); await AirOperator.deleteOne({ _id: otherOperator._id }); await User.deleteOne({ _id: otherUser._id });
    require('../server/services/realtimeService').setIo(null); await mongoose.disconnect();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
