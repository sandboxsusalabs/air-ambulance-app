const path = require('path');
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const assert = require('assert/strict');
const mongoose = require('../server/node_modules/mongoose');
const User = require('../server/models/User');
const Hospital = require('../server/models/Hospital');
const AirOperator = require('../server/models/AirOperator');
const Airport = require('../server/models/Airport');
const Fleet = require('../server/models/Fleet');
const PartnerOnboarding = require('../server/models/PartnerOnboarding');
const PublicListing = require('../server/models/PublicListing');
const AdminAuditEvent = require('../server/models/AdminAuditEvent');
const { signToken } = require('../server/middleware/auth');

const forbidden = /(?:^|_)(?:_?id|tail.?number|position|lat|lng|longitude|latitude|price|pricing|cost|beds?|icu.?count|phone|email|onboarding|document|patient|availability|aircraft.?count)(?:$|_)/i;
function scan(value, route) {
  if (Array.isArray(value)) return value.forEach((item) => scan(item, route));
  if (!value || typeof value !== 'object') return;
  for (const [key, nested] of Object.entries(value)) { assert.equal(forbidden.test(key), false, `${route} returned forbidden key ${key}`); scan(nested, route); }
}
async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  process.env.JWT_SECRET ||= `public-data-${Date.now()}`;
  await mongoose.connect(process.env.MONGO_URI);
  const tag = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const phone = `8${String(Date.now()).slice(-9)}`; const ids = { users: [], hospitals: [], operators: [], airports: [], fleets: [], onboardings: [], listings: [] }; let server;
  try {
    const [admin, rider] = await User.create([{ phone: `${phone}1`, name: 'Public Listing Admin', role: 'admin' }, { phone: `${phone}2`, name: 'Public Listing Rider', role: 'rider' }]); ids.users.push(admin._id, rider._id);
    const unverifiedHospital = await Hospital.create({ name: `Unverified Test Hospital ${tag}`, city: 'Chennai', state: 'Tamil Nadu', address: 'Test Road', lat: 13, lng: 80, specialties: ['Cardiac care'] }); ids.hospitals.push(unverifiedHospital._id);
    const hiddenHospital = await Hospital.create({ name: `Hidden Test Hospital ${tag}`, city: 'Pune', state: 'Maharashtra', address: 'Test Road', lat: 18, lng: 73, specialties: ['Trauma care'] }); ids.hospitals.push(hiddenHospital._id);
    const hospital = await Hospital.create({ name: `Public Test Hospital ${tag}`, city: 'Chennai', state: 'Tamil Nadu', address: 'Test Road', lat: 13, lng: 80, specialties: ['Cardiac care'], phone: '9876543210' }); ids.hospitals.push(hospital._id);
    const operator = await AirOperator.create({ companyName: `Public Test Operator ${tag}`, city: 'Chennai', contactPhone: '9876543210' }); ids.operators.push(operator._id);
    const airport = await Airport.create({ name: 'Public Test Airport', code: `Q${String(Date.now()).slice(-2)}`, city: 'Chennai', lat: 13, lng: 80 }); ids.airports.push(airport._id);
    await AirOperator.updateOne({ _id: operator._id }, { $addToSet: { baseAirports: airport._id } });
    const fleet = await Fleet.create({ tailNumber: `PUB-${String(Date.now()).slice(-8)}`, aircraftType: 'Turboprop', model: 'Private test model', baseAirport: airport._id, operator: operator._id, capacity: 2, cruiseSpeed: 400, pricePerKm: 100, status: 'available' }); ids.fleets.push(fleet._id);
    const checklist = (withPermission) => [{ key: 'registration', label: 'Registration', done: true, evidenceReference: 'TEST-REG' }, ...(withPermission ? [{ key: 'written_permission', label: 'Written permission to list', done: true, evidenceReference: 'TEST-WRITTEN-PERMISSION' }] : [])];
    const [unverified, missingPermission, verified, operatorOnboarding] = await PartnerOnboarding.create([
      { type: 'hospital', hospital: unverifiedHospital._id, status: 'in_review', checklist: checklist(true) },
      { type: 'hospital', hospital: hiddenHospital._id, status: 'verified', checklist: checklist(false) },
      { type: 'hospital', hospital: hospital._id, status: 'verified', checklist: checklist(true) },
      { type: 'operator', operator: operator._id, status: 'verified', checklist: checklist(true) },
    ]); ids.onboardings.push(unverified._id, missingPermission._id, verified._id, operatorOnboarding._id);
    const { app } = require('../server/index'); server = app.listen(0); await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, token, method = 'GET', body) => { const response = await fetch(`${base}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); let data = {}; try { data = await response.json(); } catch {} return { status: response.status, data, headers: response.headers }; };
    const adminToken = signToken(admin), riderToken = signToken(rider);
    const payload = (listed, reason) => ({ listed, displayName: 'Neutral public name', shortDescription: 'A listed care or transport partner.', publicCapabilities: listed === false ? ['Cardiac care'] : ['Cardiac care'], reason });
    const deniedUnverified = await request(`/api/public/admin/hospital/${unverifiedHospital._id}`, adminToken, 'PUT', payload(true, 'Test eligibility')); assert.equal(deniedUnverified.status, 409, 'unverified partner cannot be listed');
    await PartnerOnboarding.deleteOne({ _id: unverified._id });
    const deniedPermission = await request(`/api/public/admin/hospital/${hiddenHospital._id}`, adminToken, 'PUT', { ...payload(true, 'Test eligibility'), publicCapabilities: ['Trauma care'] }); assert.equal(deniedPermission.status, 409, 'missing listing permission cannot be listed');
    assert.equal((await request(`/api/public/admin/hospital/${hospital._id}`, riderToken, 'PUT', payload(true, 'Test access'))).status, 403, 'only admins may change listings');
    assert.equal((await request(`/api/public/admin/hospital/${hospital._id}`, adminToken, 'PUT', { ...payload(true, ''), reason: '' })).status, 400, 'a reason is required');
    assert.equal((await request(`/api/public/admin/hospital/${hospital._id}`, adminToken, 'PUT', payload(true, 'Show in public directory'))).status, 200);
    assert.equal((await request(`/api/public/admin/hospital/${hiddenHospital._id}`, adminToken, 'PUT', { ...payload(true, 'Show in public directory'), publicCapabilities: ['Trauma care'] })).status, 409);
    missingPermission.checklist.push({ key: 'written_permission', label: 'Written permission to list', done: true, evidenceReference: 'TEST-WRITTEN-PERMISSION' }); await missingPermission.save();
    const otherOnboarding = missingPermission;
    assert.equal((await request(`/api/public/admin/hospital/${hiddenHospital._id}`, adminToken, 'PUT', { ...payload(true, 'Show hidden fixture'), publicCapabilities: ['Trauma care'] })).status, 200);
    const publicPartners = await request('/api/public/partners'); assert.equal(publicPartners.status, 200); scan(publicPartners.data, '/api/public/partners'); assert.match(publicPartners.headers.get('cache-control'), /public, max-age=/);
    assert.ok(publicPartners.data.partners.some((x) => x.type === 'hospital' && x.displayName === 'Neutral public name'));
    const coverage = await request('/api/public/coverage'); assert.equal(coverage.status, 200); scan(coverage.data, '/api/public/coverage'); assert.ok(coverage.data.generatedAt); assert.ok(coverage.data.airports.some((x) => x.code === airport.code));
    const toggleHidden = await request(`/api/public/admin/hospital/${hiddenHospital._id}`, adminToken, 'PUT', { ...payload(false, 'Hide from public directory'), publicCapabilities: ['Trauma care'] }); assert.equal(toggleHidden.status, 200);
    assert.equal((await request('/api/public/partners')).data.partners.some((x) => x.slug === toggleHidden.data.listing.slug), false, 'hidden partner disappears from public endpoint');
    const listingAudit = await AdminAuditEvent.findOne({ action: 'public_listing.hide', reason: 'Hide from public directory' }).lean(); assert.ok(listingAudit, 'toggle is audit logged');
    assert.ok(listingAudit.reason);
    // Re-list a second fixture and prove a suspended onboarding immediately removes it.
    await request(`/api/public/admin/hospital/${hiddenHospital._id}`, adminToken, 'PUT', { ...payload(true, 'Restore for suspension test'), publicCapabilities: ['Trauma care'] });
    assert.equal((await request(`/api/admin/console/partners/${otherOnboarding._id}/suspend`, adminToken, 'PATCH', { reason: 'Suspend public listing fixture' })).status, 200, 'partner suspension remains available to admins');
    assert.equal((await request('/api/public/partners')).data.partners.some((x) => x.displayName === 'Neutral public name' && x.city === 'Pune'), false, 'suspended partner disappears from public endpoint');
    assert.equal((await request('/api/health')).status, 200); assert.equal((await request('/api/airports')).status, 200, 'existing airport endpoint remains available');
    let limited = false; for (let i = 0; i < 65; i += 1) if ((await request('/api/public/coverage')).status === 429) { limited = true; break; } assert.ok(limited, 'public endpoints enforce the per-minute rate limit');
    console.log('Public data test passed: verification and permission gates, public redaction scan, hide and suspension filtering, admin access, required reasons, audit logging, cache headers, rate limiting, and existing API health/airport routes.');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    const listingRows = await PublicListing.find({ partner: { $in: ids.hospitals.concat(ids.operators) } }).select('_id').lean();
    if (listingRows.length) await AdminAuditEvent.deleteMany({ targetType: 'public_listing', targetId: { $in: listingRows.map((row) => String(row._id)) } });
    await PublicListing.deleteMany({ partner: { $in: ids.hospitals.concat(ids.operators) } });
    if (ids.onboardings.length) await PartnerOnboarding.deleteMany({ _id: { $in: ids.onboardings } });
    if (ids.fleets.length) await Fleet.deleteMany({ _id: { $in: ids.fleets } });
    if (ids.airports.length) await Airport.deleteMany({ _id: { $in: ids.airports } });
    if (ids.hospitals.length) await Hospital.deleteMany({ _id: { $in: ids.hospitals } });
    if (ids.operators.length) await AirOperator.deleteMany({ _id: { $in: ids.operators } });
    if (ids.users.length) await User.deleteMany({ _id: { $in: ids.users } });
    await mongoose.disconnect();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
