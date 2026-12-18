const path = require('path');
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const assert = require('assert/strict');
const mongoose = require('../server/node_modules/mongoose');
const User = require('../server/models/User');
const Booking = require('../server/models/Booking');
const Setting = require('../server/models/Setting');
const AdminAuditEvent = require('../server/models/AdminAuditEvent');
const defaults = require('../server/config/adminSettings');
const { signToken } = require('../server/middleware/auth');
const { getSetting, clearSettingCache } = require('../server/services/settingService');

async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  process.env.JWT_SECRET ||= `admin-console-b-test-${Date.now()}`;
  await mongoose.connect(process.env.MONGO_URI);
  const phone = `8${String(Date.now()).slice(-9)}`, patientName = `CSV Private Patient ${Date.now()}`, patientPhone = `9${String(Date.now()).slice(-9)}`;
  let admin, rider, booking, server; const oldSetting = await Setting.findOne({ key: 'quote.responseTargetMinutes' }).lean();
  try {
    [admin, rider] = await User.create([{ phone: `${phone}1`, name: 'Console B Admin', role: 'admin' }, { phone: `${phone}2`, name: 'Console B Rider', role: 'rider' }]);
    booking = await Booking.create({ rider: rider._id, type: 'instant', mode: 'ground', patient: { name: patientName, phone: patientPhone, condition: 'Private test condition', attendants: 1, pickupTime: new Date(), emergencyLevel: 'urgent', lat: 13, lng: 80 }, journeyStages: [{ type: 'ground-transfer', origin: 'Test pickup', destination: 'Test hospital', distance: 1, time: 10, cost: 500 }], totalCost: 500 });
    const { app } = require('../server/index'); server = app.listen(0); await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}`; const adminToken = signToken(admin), riderToken = signToken(rider);
    const request = async (url, token, method = 'GET', body, responseType) => { const response = await fetch(`${base}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: response.status, data: responseType === 'text' ? await response.text() : await response.json() }; };
    assert.ok([401, 403].includes((await request('/api/admin/console/settings', riderToken)).status), 'non-admin settings access is denied');
    assert.ok([401, 403].includes((await request('/api/admin/console/audit', riderToken)).status), 'non-admin audit access is denied');
    assert.ok([401, 403].includes((await request('/api/admin/console/reports', riderToken)).status), 'non-admin report access is denied');
    const missingReason = await request('/api/admin/console/settings/quote.responseTargetMinutes', adminToken, 'PUT', { value: 23 }); assert.equal(missingReason.status, 400);
    const updated = await request('/api/admin/console/settings/quote.responseTargetMinutes', adminToken, 'PUT', { value: 23, reason: 'Validate quote target' }); assert.equal(updated.status, 200);
    assert.ok(await AdminAuditEvent.exists({ actor: admin._id, action: 'setting.update', targetId: 'quote.responseTargetMinutes', reason: 'Validate quote target' }));
    const config = defaults.find((x) => x.key === 'quote.responseTargetMinutes');
    await request('/api/admin/console/settings/quote.responseTargetMinutes/reset', adminToken, 'POST', { reason: 'Restore test default' });
    await Setting.deleteOne({ key: 'console-test.missing-setting' }); clearSettingCache('console-test.missing-setting');
    assert.equal(await getSetting('console-test.missing-setting', 'current-default'), 'current-default', 'missing settings use the supplied current default');
    assert.equal(config.value, 15);

    const missingExportReason = await request('/api/admin/console/reports/export/requests', adminToken, 'POST', { reason: '' }); assert.equal(missingExportReason.status, 400);
    const exported = await request('/api/admin/console/reports/export/requests', adminToken, 'POST', { reason: 'Test private-safe export' }, 'text');
    assert.equal(exported.status, 200, String(exported.data).slice(0, 300)); assert.ok(exported.data.includes('"category","count"'), String(exported.data).slice(0, 300)); assert.equal(exported.data.includes(patientName), false); assert.equal(exported.data.includes(patientPhone), false);
    assert.ok(await AdminAuditEvent.exists({ actor: admin._id, action: 'report.export', targetType: 'requests', reason: 'Test private-safe export' }));

    await AdminAuditEvent.create({ actor: admin._id, action: 'test.redaction', targetType: 'test', targetId: 'redaction', reason: 'safe', before: { name: patientName, phone: patientPhone }, after: { token: 'TEST_TOKEN_SECRET', otp: 'TEST_OTP_SECRET', password: 'TEST_PASSWORD_SECRET' }, ip: 'test' });
    const audit = await request('/api/admin/console/audit?text=test.redaction', adminToken);
    assert.equal(audit.status, 200); const serialized = JSON.stringify(audit.data); for (const secret of [patientName, patientPhone, 'TEST_TOKEN_SECRET', 'TEST_OTP_SECRET', 'TEST_PASSWORD_SECRET']) assert.equal(serialized.includes(secret), false, `audit must redact ${secret}`);
    assert.ok(audit.data.events.some((event) => event.action === 'test.redaction'));
    console.log('Admin Console B test passed: admin-only routes, reasoned and audited settings, fallback defaults, authenticated audited CSV export without patient identifiers, and sensitive audit-field redaction.');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (booking) await Booking.deleteOne({ _id: booking._id });
    if (admin || rider) await User.deleteMany({ _id: { $in: [admin?._id, rider?._id].filter(Boolean) } });
    if (oldSetting) await Setting.replaceOne({ key: oldSetting.key }, oldSetting); else await Setting.deleteOne({ key: 'quote.responseTargetMinutes' });
    clearSettingCache('quote.responseTargetMinutes');
    await mongoose.disconnect();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
