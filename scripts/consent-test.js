const path = require('path');
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const assert = require('assert/strict');
const mongoose = require('../server/node_modules/mongoose');
const User = require('../server/models/User');
const Booking = require('../server/models/Booking');
const Quote = require('../server/models/Quote');
const Fleet = require('../server/models/Fleet');
const Airport = require('../server/models/Airport');
const ConsentRecord = require('../server/models/ConsentRecord');
const PrivacyNotice = require('../server/models/PrivacyNotice');
const { signToken } = require('../server/middleware/auth');
const consentService = require('../server/services/consentService');

async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  process.env.JWT_SECRET ||= `consent-test-${Date.now()}`;
  await mongoose.connect(process.env.MONGO_URI);
  const tag = `${Date.now()}-${Math.random().toString(16).slice(2)}`, phone = `8${String(Date.now()).slice(-9)}`;
  const created = { users: [], bookings: [], quotes: [] }; let server;
  try {
    const noticeDefs = [
      { type: 'privacy', title: 'Privacy notice', body: 'Draft, pending legal review. Privacy information.', purposes: ['Coordinate transfer'] },
      { type: 'terms', title: 'Terms', body: 'Draft, pending legal review. Terms.', purposes: ['Use service'] },
      { type: 'disclaimer', title: 'Disclaimer', body: 'Draft, pending legal review. Estimates and availability are indicative.', purposes: ['Understand limitations'] },
    ];
    for (const item of noticeDefs) if (!await PrivacyNotice.exists({ type: item.type, language: 'en' })) await PrivacyNotice.create({ ...item, version: 1, language: 'en', effectiveFrom: new Date(), active: true });
    const notices = await PrivacyNotice.find({ active: true, language: 'en' }).lean(); const versions = Object.fromEntries(['privacy', 'terms', 'disclaimer'].map((type) => [type, String(notices.find((n) => n.type === type)?.version || '')]));
    const [rider, otherRider] = await User.create([{ phone: `${phone}1`, name: `Consent Rider ${tag}`, role: 'rider' }, { phone: `${phone}2`, name: `Other Rider ${tag}`, role: 'rider' }]); created.users.push(rider._id, otherRider._id);
    const { app } = require('../server/index'); server = app.listen(0); await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}`, riderToken = signToken(rider), otherToken = signToken(otherRider);
    const request = async (url, token, method = 'GET', body) => { const response = await fetch(`${base}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: response.status, data: await response.json() }; };
    const common = { mode: 'ground', patient: { name: `Patient ${tag}`, age: 34, phone: '9876543210', condition: 'Test condition', attendants: 1, pickupTime: new Date(Date.now() + 3 * 3600000).toISOString(), emergencyLevel: 'urgent', lat: 13, lng: 80 }, hospitalSnapshot: { name: 'Consent Test Hospital', lat: 13.1, lng: 80.1 }, distanceKm: 10, durationMinutes: 25 };
    const missing = await request('/api/bookings', riderToken, 'POST', common); assert.equal(missing.status, 400, 'booking without consent is rejected');
    const validConsent = { purposes: ['privacy', 'terms', 'disclaimer'], noticeVersions: versions, givenBy: 'representative', relationship: 'parent', basis: 'consent', method: 'web' };
    const instant = await request('/api/bookings', riderToken, 'POST', { ...common, type: 'instant', consent: validConsent }); assert.equal(instant.status, 201, instant.data.message); created.bookings.push(instant.data.booking._id);
    const instantRecord = await ConsentRecord.findOne({ booking: instant.data.booking._id }).lean(); assert.ok(instantRecord); assert.deepEqual(instantRecord.noticeVersions, versions); assert.equal(instantRecord.relationship, 'parent');
    const serializedConsent = JSON.stringify(instantRecord); assert.equal(serializedConsent.includes(`Patient ${tag}`), false); assert.equal(serializedConsent.includes('9876543210'), false); assert.equal(serializedConsent.includes('Test condition'), false);
    const schedule = await request('/api/bookings', riderToken, 'POST', { ...common, type: 'scheduled', scheduledFor: new Date(Date.now() + 4 * 3600000).toISOString(), consent: validConsent }); assert.equal(schedule.status, 201, schedule.data.message); created.bookings.push(schedule.data.booking._id);
    const emergencyConsent = { givenBy: 'representative', relationship: 'friend', basis: 'emergency_authority', emergencyNote: 'Patient cannot respond during emergency.', method: 'web' };
    const emergency = await request('/api/bookings', riderToken, 'POST', { ...common, type: 'scheduled', scheduledFor: new Date(Date.now() + 5 * 3600000).toISOString(), consent: emergencyConsent }); assert.equal(emergency.status, 201, emergency.data.message); created.bookings.push(emergency.data.booking._id);
    assert.equal(await ConsentRecord.exists({ booking: emergency.data.booking._id, basis: 'emergency_authority' }).then(Boolean), true, 'emergency path does not require the checkboxes and is flagged for review');
    assert.equal((await request('/api/consent/bookings/' + instant.data.booking._id, otherToken)).status, 404, 'another rider cannot read the booking consent');
    const otherRecords = await request('/api/consent/mine', otherToken); assert.equal(otherRecords.status, 200); assert.equal(otherRecords.data.records.some((r) => String(r.booking) === String(instant.data.booking._id)), false);

    const fleet = await Fleet.findOne({ status: 'available', operator: { $ne: null } }).lean(); const departure = fleet && await Airport.findById(fleet.baseAirport).lean(); const arrival = departure && await Airport.findOne({ _id: { $ne: departure._id } }).lean();
    if (fleet && departure && arrival) {
      const quoteBody = { mode: 'air', type: 'instant', fleetId: fleet._id, aircraftId: fleet._id, departureAirportId: departure._id, arrivalAirportId: arrival._id, hospitalSnapshot: { name: 'Quote Consent Hospital', lat: 13.2, lng: 80.2 }, patient: { ...common.patient, pickupTime: new Date().toISOString() }, consent: validConsent };
      const quoteResult = await request('/api/quotes/requests', riderToken, 'POST', quoteBody); assert.equal(quoteResult.status, 201, quoteResult.data.message); const quote = quoteResult.data.quotes?.[0]; assert.ok(quote, 'quote request still works with consent'); created.quotes.push(...(quoteResult.data.quotes || []).map((q) => q._id));
      assert.ok(await ConsentRecord.exists({ quoteRef: quote.requestRef, user: rider._id }));
    }
    const records = await ConsentRecord.find().sort({ sequence: 1 }).lean(); const checked = consentService.verifyRecords(records); assert.equal(checked.valid, true, JSON.stringify(checked));
    const altered = records.map((record) => ({ ...record })); altered[altered.length - 1].emergencyNote = `${altered.at(-1).emergencyNote} altered`;
    assert.equal(consentService.verifyRecords(altered).valid, false, 'tampering with hashed record fields breaks verification');
    const admin = await User.create({ phone: `${phone}3`, name: 'Consent Admin', role: 'admin' }); created.users.push(admin._id);
    assert.ok([401, 403].includes((await request('/api/admin/consent', riderToken)).status), 'non-admin cannot read all consent records');
    const adminToken = signToken(admin); const chain = await request('/api/admin/consent/verify-chain', adminToken); assert.equal(chain.status, 200); assert.equal(chain.data.valid, true);
    const adminRows = await request('/api/admin/consent?emergency=true', adminToken); assert.equal(adminRows.status, 200); const adminJson = JSON.stringify(adminRows.data); assert.equal(adminJson.includes(`Patient ${tag}`), false); assert.equal(adminJson.includes('9876543210'), false);
    console.log('Consent test passed: booking consent enforcement, notice version linking, instant/scheduled/emergency bookings, rider privacy, quote requests, hash chain verification and tamper detection.');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (created.quotes.length) await Quote.deleteMany({ _id: { $in: created.quotes } });
    if (created.bookings.length) await Booking.deleteMany({ _id: { $in: created.bookings } });
    if (created.users.length) await User.deleteMany({ _id: { $in: created.users } });
    await mongoose.disconnect();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
