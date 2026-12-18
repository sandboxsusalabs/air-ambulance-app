const assert = require('node:assert/strict');
const path = require('node:path');
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const mongoose = require('../server/node_modules/mongoose');
const User = require('../server/models/User');
const Fleet = require('../server/models/Fleet');
const Airport = require('../server/models/Airport');
const Hospital = require('../server/models/Hospital');
const Quote = require('../server/models/Quote');
const Booking = require('../server/models/Booking');
const Duty = require('../server/models/Duty');
const FareRecord = require('../server/models/FareRecord');
const AirOperator = require('../server/models/AirOperator');
const PricingRule = require('../server/models/PricingRule');
const { io } = require('../client/node_modules/socket.io-client');

const base = process.env.QUOTE_TEST_BASE_URL || 'http://localhost:5000/api';
const createdQuotes = [];
const createdBookings = [];
const changedFleet = new Set();
const createdFareRecords = [];
const sockets = [];
function socketEvent(socket, event, timeoutMs = 5000, predicate = () => true) { return new Promise((resolve, reject) => { const timer = setTimeout(() => { socket.off(event, onEvent); reject(new Error(`Timed out waiting for ${event}`)); }, timeoutMs); const onEvent = (payload) => { if (!predicate(payload)) return; clearTimeout(timer); socket.off(event, onEvent); resolve(payload); }; socket.on(event, onEvent); }); }
async function connectSocket(token) { const socket = io(base.replace(/\/api\/?$/, ''), { auth: { token }, transports: ['websocket'] }); sockets.push(socket); await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Socket connection timed out')), 5000); socket.once('connect', () => { clearTimeout(timer); resolve(); }); socket.once('connect_error', (error) => { clearTimeout(timer); reject(error); }); }); return socket; }
async function call(route, { token, method = 'GET', body } = {}) {
  const response = await fetch(`${base}${route}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.message || `${method} ${route} failed (${response.status})`), { status: response.status, data });
  return data;
}
async function tokenFor(phone, role) { return (await call('/auth/verify-otp', { method: 'POST', body: { phone, otp: '123456', role } })).token; }
async function requestBody(fleet, airport, hospital) {
  return { mode: 'air', type: 'instant', patient: { name: 'Quote flow integration test', age: 44, gender: 'Not specified', phone: '9000000001', condition: 'Integration test only', attendants: 1, pickupTime: new Date(Date.now() + 3600000).toISOString(), emergencyLevel: 'stable', lat: airport.lat, lng: airport.lng }, hospitalSnapshot: { name: hospital.name, type: hospital.type || 'specialised', speciality: hospital.speciality || '', phone: hospital.phone || '', lat: hospital.lat, lng: hospital.lng }, fleetId: String(fleet._id), aircraftId: String(fleet._id), departureAirportId: String(airport._id), addOns: [] };
}
async function createRequest(riderToken, fleet, airport, hospital) {
  const result = await call('/quotes/requests', { token: riderToken, method: 'POST', body: await requestBody(fleet, airport, hospital) });
  assert.ok(result.quotes?.length, 'quote request should address at least one operator');
  createdQuotes.push(...result.quotes.map((quote) => quote._id));
  return result.quotes[0];
}
async function operatorTokenFor(quote) {
  const full = await Quote.findById(quote._id || quote).select('operator').lean();
  const operator = await AirOperator.findById(full.operator).populate('users', 'phone').lean();
  const account = operator?.users?.find((user) => user.phone);
  assert.ok(account, 'target operator has a login');
  return tokenFor(account.phone, 'operator');
}
async function selectAvailableFixture(exclude = []) {
  const fleet = await Fleet.findOne({ status: 'available', operator: { $ne: null }, _id: { $nin: exclude } }).populate('operator').lean();
  assert.ok(fleet?.operator, 'available operator aircraft fixture is required');
  const airport = await Airport.findById(fleet.baseAirport).lean();
  const hospitals = await Hospital.find().lean();
  const hospital = hospitals.sort((a, b) => Math.abs(b.lat - airport.lat) + Math.abs(b.lng - airport.lng) - (Math.abs(a.lat - airport.lat) + Math.abs(a.lng - airport.lng)))[0];
  assert.ok(airport && hospital, 'airport and hospital fixtures are required');
  return { fleet, airport, hospital };
}
async function run() {
  assert.ok(process.env.MONGO_URI, 'MONGO_URI must be configured');
  await mongoose.connect(process.env.MONGO_URI);
  assert.ok(await PricingRule.exists({ active: true }), 'at least one active pricing rule must exist; seed fare rules first');
  const rider = await User.findOne({ role: 'rider' }).lean();
  const admin = await User.findOne({ role: 'admin' }).lean();
  assert.ok(rider && admin, 'seeded rider and admin accounts are required');
  const riderToken = await tokenFor(rider.phone, 'rider');
  const adminToken = await tokenFor(admin.phone, 'admin');
  const auditBefore = await call('/quotes/admin', { token: adminToken });
  assert.ok(auditBefore.quotes, 'admin quote endpoint should be available');
  let riderBlockedFromAdmin = false;
  try { await call('/quotes/admin', { token: riderToken }); } catch (error) { riderBlockedFromAdmin = [401, 403].includes(error.status); }
  assert.ok(riderBlockedFromAdmin, 'rider must not access the admin quote audit');
  let anonymousBlocked = false;
  try { await call('/quotes/admin'); } catch (error) { anonymousBlocked = [401, 403].includes(error.status); }
  assert.ok(anonymousBlocked, 'anonymous users must not access the admin quote audit');

  const initial = await selectAvailableFixture();
  const initialOperator = await AirOperator.findById(initial.fleet.operator._id).populate('users', 'phone').lean();
  const operatorToken = await tokenFor(initialOperator.users.find((user) => user.phone).phone, 'operator');
  const operatorSocket = await connectSocket(operatorToken);
  const riderSocket = await connectSocket(riderToken);
  const newRequestEvent = socketEvent(operatorSocket, 'quote:new');
  const operatorUpdateEvent = socketEvent(operatorSocket, 'quote:updated');
  const riderRequestEvent = socketEvent(riderSocket, 'quote:updated');
  const summaryBefore = await call('/operator/quotes/summary', { token: operatorToken });
  let riderBlockedFromOperatorSummary = false;
  try { await call('/operator/quotes/summary', { token: riderToken }); } catch (error) { riderBlockedFromOperatorSummary = [401, 403].includes(error.status); }
  assert.ok(riderBlockedFromOperatorSummary, 'rider must not access operator quote summaries');
  const beforeBookings = await Booking.countDocuments({ rider: rider._id });
  const beforeDuties = await Duty.countDocuments();
  const requested = await createRequest(riderToken, initial.fleet, initial.airport, initial.hospital);
  const [newEvent, operatorCreatedEvent, riderCreatedEvent] = await Promise.all([newRequestEvent, operatorUpdateEvent, riderRequestEvent]);
  assert.equal(newEvent.activity, 'new_request');
  assert.equal(operatorCreatedEvent.activity, 'new_request');
  assert.equal(riderCreatedEvent.actorRole, 'rider');
  const summaryAfterRequest = await call('/operator/quotes/summary', { token: operatorToken });
  assert.ok(summaryAfterRequest.newRequests > summaryBefore.newRequests, 'operator summary should count the new unviewed request');
  const isNewList = await call('/quotes/operator/requests', { token: operatorToken });
  assert.equal(isNewList.quotes.find((quote) => quote._id === requested._id)?.isNew, true);
  await call(`/quotes/${requested._id}/seen`, { token: operatorToken, method: 'POST', body: {} });
  const summaryAfterSeen = await call('/operator/quotes/summary', { token: operatorToken });
  assert.equal(summaryAfterSeen.newRequests, summaryAfterRequest.newRequests - 1, 'server-persisted seen state should clear the new badge');
  const afterReloadList = await call('/quotes/operator/requests', { token: operatorToken });
  assert.equal(afterReloadList.quotes.find((quote) => quote._id === requested._id)?.isNew, false, 'seen state should persist across list reloads');
  const questionSummaryBefore = await call('/operator/quotes/summary', { token: operatorToken });
  const questionSocketEvent = socketEvent(operatorSocket, 'quote:updated');
  await call(`/quotes/${requested._id}/question`, { token: riderToken, method: 'POST', body: { note: 'Please confirm ground transfer details.' } });
  const questionEvent = await questionSocketEvent;
  assert.equal(questionEvent.activity, 'question');
  const questionSummaryAfter = await call('/operator/quotes/summary', { token: operatorToken });
  assert.equal(questionSummaryAfter.unreadQuestions, questionSummaryBefore.unreadQuestions + 1, 'operator summary should count unread rider questions');
  await call(`/quotes/${requested._id}/seen`, { token: operatorToken, method: 'POST', body: {} });
  const questionSummarySeen = await call('/operator/quotes/summary', { token: operatorToken });
  assert.equal(questionSummarySeen.unreadQuestions, questionSummaryBefore.unreadQuestions, 'opening a request should clear its unread rider questions');
  const afterRequestBookings = await Booking.countDocuments({ rider: rider._id });
  const afterRequestDuties = await Duty.countDocuments();
  assert.equal(afterRequestBookings, beforeBookings, 'requesting a quote must not create a booking');
  assert.equal(afterRequestDuties, beforeDuties, 'requesting a quote must not start dispatch');
  const riderQuoteEvent = socketEvent(riderSocket, 'quote:updated');
  const operatorSentEvent = socketEvent(operatorSocket, 'quote:updated');
  const unreadBeforeSend = await call('/quotes/summary', { token: riderToken });
  const sent = await call(`/quotes/operator/requests/${requested._id}/quote`, { token: operatorToken, method: 'POST', body: { operatorCharge: 800000, inclusions: ['Aircraft and crew'], exclusions: ['Hospital charges'], validityHours: 2 } });
  const [riderSent, operatorSent] = await Promise.all([riderQuoteEvent, operatorSentEvent]);
  assert.equal(riderSent.activity, 'quoted');
  assert.equal(riderSent.actorRole, 'operator');
  assert.equal(operatorSent.activity, 'quoted');
  const unreadAfterSend = await call('/quotes/summary', { token: riderToken });
  assert.ok(unreadAfterSend.unreadQuotes > unreadBeforeSend.unreadQuotes, 'rider summary should count an unread quote');
  await call(`/quotes/${requested._id}/seen`, { token: riderToken, method: 'POST', body: {} });
  const unreadAfterSeen = await call('/quotes/summary', { token: riderToken });
  assert.equal(unreadAfterSeen.unreadQuotes, unreadAfterSend.unreadQuotes - 1, 'rider seen state should persist and clear its badge');
  const customerCopy = await call(`/quotes/${requested._id}`, { token: riderToken });
  assert.equal(customerCopy.status, 'quoted');
  assert.ok(!JSON.stringify(customerCopy).match(/operatorCharge|aeromedShare/i), 'customer API must not contain internal price fields');
  const oldTotal = sent.operatorCharge === undefined ? customerCopy.total : customerCopy.total;
  const revisionSocketEvent = socketEvent(riderSocket, 'quote:updated');
  await call(`/quotes/operator/requests/${requested._id}/revise`, { token: operatorToken, method: 'POST', body: { operatorCharge: 850000, validityHours: 2, reason: 'Updated aircraft positioning cost' } });
  const revisionEvent = await revisionSocketEvent;
  assert.equal(revisionEvent.activity, 'revised');
  assert.ok((await call('/quotes/summary', { token: riderToken })).unreadQuotes > unreadAfterSeen.unreadQuotes, 'a later revision should become unread again after the earlier version was seen');
  const revised = await call(`/quotes/${requested._id}`, { token: riderToken });
  assert.equal(revised.status, 'revised');
  assert.equal(revised.revisions.at(-1).oldTotal, oldTotal);
  assert.equal(revised.revisions.at(-1).reason, 'Updated aircraft positioning cost');
  const acceptedSocketEvent = socketEvent(operatorSocket, 'quote:updated', 5000, (event) => event.quoteId === requested._id);
  const riderAcceptedEvent = socketEvent(riderSocket, 'quote:updated', 5000, (event) => event.quoteId === requested._id);
  const accepted = await call(`/quotes/${requested._id}/accept`, { token: riderToken, method: 'POST', body: {} });
  createdBookings.push(accepted.booking); changedFleet.add(String(initial.fleet._id));
  assert.equal((await acceptedSocketEvent).activity, 'accepted', 'operator should receive rider acceptance');
  assert.equal((await riderAcceptedEvent).activity, 'accepted');
  assert.equal(accepted.status, 'accepted');
  assert.ok(accepted.booking, 'acceptance should create a normal booking');
  const acceptedBooking = await Booking.findById(accepted.booking).lean();
  assert.equal(acceptedBooking?.duties?.length, 3, 'acceptance should create the existing three dispatch duties');
  const dispatchStarted = await Duty.find({ booking: accepted.booking }).lean();
  assert.ok(dispatchStarted.some((duty) => duty.offers?.some((offer) => offer.outcome === 'pending')), 'acceptance should start the existing dispatch offers');
  const adminAudit = await call('/quotes/admin', { token: adminToken });
  const auditedQuote = adminAudit.quotes.find((quote) => quote._id === requested._id);
  assert.ok(auditedQuote && Number.isFinite(auditedQuote.operatorCharge) && Number.isFinite(auditedQuote.aeromedShare), 'admin quote audit should include the internal breakdown');
  createdBookings.push(accepted.booking);
  changedFleet.add(String(initial.fleet._id));

  const second = await selectAvailableFixture([initial.fleet._id]);
  const declined = await createRequest(riderToken, second.fleet, second.airport, second.hospital);
  const secondOperatorToken = await operatorTokenFor(declined);
  let missingReasonRejected = false;
  try { await call(`/quotes/operator/requests/${declined._id}/decline`, { token: secondOperatorToken, method: 'POST', body: {} }); }
  catch (error) { missingReasonRejected = error.status === 400; }
  assert.ok(missingReasonRejected, 'operator decline without a reason must be rejected');
  await call(`/quotes/operator/requests/${declined._id}/decline`, { token: secondOperatorToken, method: 'POST', body: { reason: 'Test decline' } });
  assert.equal((await call(`/quotes/${declined._id}`, { token: riderToken })).status, 'declined');

  const third = await selectAvailableFixture([initial.fleet._id, second.fleet._id]);
  const expiring = await createRequest(riderToken, third.fleet, third.airport, third.hospital);
  const thirdOperatorToken = await operatorTokenFor(expiring);
  await call(`/quotes/operator/requests/${expiring._id}/quote`, { token: thirdOperatorToken, method: 'POST', body: { operatorCharge: 700000, validityHours: 2 } });
  await Quote.updateOne({ _id: expiring._id }, { $set: { validUntil: new Date(Date.now() - 1000) } });
  let expiredRejected = false;
  try { await call(`/quotes/${expiring._id}/accept`, { token: riderToken, method: 'POST', body: {} }); }
  catch (error) { expiredRejected = error.status === 409; }
  assert.ok(expiredRejected, 'expired quote acceptance must be rejected');

  const normal = await selectAvailableFixture([initial.fleet._id, second.fleet._id, third.fleet._id]);
  const normalResult = await call('/bookings', { token: riderToken, method: 'POST', body: await requestBody(normal.fleet, normal.airport, normal.hospital) });
  assert.ok(normalResult.booking?._id || normalResult._id, 'normal Book now API must remain operational');
  const normalId = normalResult.booking?._id || normalResult._id;
  createdBookings.push(normalId); changedFleet.add(String(normal.fleet._id));
  const quoteDocs = await Quote.find({ _id: { $in: createdQuotes } }).select('fareRecord').lean();
  createdFareRecords.push(...quoteDocs.map((quote) => quote.fareRecord).filter(Boolean));
  console.log('Quote flow HTTP and Socket.IO integration passed: addressed new/update events, rider/operator summaries, persisted seen state, customer sanitization, no dispatch before acceptance, revision re-approval, dispatch on accept, decline reason validation, expiry rejection, role access, and normal Book now.');
}
run().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  try {
    for (const socket of sockets) socket.disconnect();
    if (createdQuotes.length) { const linkedFares = await Quote.find({ _id: { $in: createdQuotes } }).distinct('fareRecord'); createdFareRecords.push(...linkedFares.filter(Boolean)); await Quote.deleteMany({ _id: { $in: createdQuotes } }); }
    if (createdFareRecords.length) await FareRecord.deleteMany({ _id: { $in: createdFareRecords } });
    if (createdBookings.length) { await Duty.deleteMany({ booking: { $in: createdBookings } }); await Booking.deleteMany({ _id: { $in: createdBookings } }); }
    if (changedFleet.size) await Fleet.updateMany({ _id: { $in: [...changedFleet] }, status: 'on_mission' }, { $set: { status: 'available' } });
  } catch (cleanupError) { console.error('Test cleanup failed:', cleanupError.message); process.exitCode = 1; }
  await mongoose.disconnect();
});

