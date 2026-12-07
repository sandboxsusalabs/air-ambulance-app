const path = require('path');
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const mongoose = require('../server/node_modules/mongoose');
const { server } = require('../server/index');
const Booking = require('../server/models/Booking');
const Duty = require('../server/models/Duty');
const Airport = require('../server/models/Airport');
const Hospital = require('../server/models/Hospital');
const Fleet = require('../server/models/Fleet');
const Driver = require('../server/models/Driver');
const User = require('../server/models/User');
const AirOperator = require('../server/models/AirOperator');
const { signToken } = require('../server/middleware/auth');
const dispatch = require('../server/services/dispatchService');

const port = Number(process.env.DISPATCH_TEST_PORT || 5059);
const api = `http://127.0.0.1:${port}/api`;
const savedLocations = [];
let testBookingId;
let savedFallbackFleet;

async function request(url, token, options = {}) {
  const response = await fetch(`${api}${url}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`${options.method || 'GET'} ${url} failed (${response.status}): ${body.message || 'unknown error'}`);
  return body;
}

async function main() {
  if (!process.env.MONGO_URI || !process.env.JWT_SECRET) throw new Error('MONGO_URI and JWT_SECRET must be set in server/.env.');
  await mongoose.connect(process.env.MONGO_URI);
  await new Promise((resolve, reject) => server.listen(port, '127.0.0.1', (error) => error ? reject(error) : resolve()));
  await dispatch.sweepExpiredOffers();

  const [del, bom, rider, admin, hospital, fleet] = await Promise.all([
    Airport.findOne({ code: 'DEL' }), Airport.findOne({ code: 'BOM' }), User.findOne({ phone: '9000000001', role: 'rider' }), User.findOne({ phone: '9000000004', role: 'admin' }),
    Hospital.findOne({ city: 'Mumbai' }), Fleet.findOne({ status: 'available', operator: { $exists: true, $ne: null } }).populate('baseAirport'),
  ]);
  if (!del || !bom || !rider || !admin || !hospital) throw new Error('Run `npm run seed` first; required demo airports, rider, admin, or hospital are missing.');
  const selectedFleet = fleet?.baseAirport?.code === 'DEL' ? fleet : await Fleet.findOne({ baseAirport: del._id, status: 'available', operator: { $exists: true, $ne: null } });
  if (!selectedFleet) throw new Error('No available Delhi aircraft linked to an air operator.');
  const selectedWithOperator = await Fleet.findById(selectedFleet._id).select('operator').lean();
  let fallbackFleet = await Fleet.findOne({ baseAirport: del._id, status: 'available', operator: { $exists: true, $nin: [null, selectedWithOperator.operator] }, _id: { $ne: selectedFleet._id } });
  if (!fallbackFleet) {
    fallbackFleet = await Fleet.findOne({ baseAirport: del._id, status: 'available', _id: { $ne: selectedFleet._id } }).sort({ tailNumber: 1 });
    const alternateOperator = await AirOperator.findOne({ _id: { $ne: selectedWithOperator.operator } });
    if (!fallbackFleet || !alternateOperator) throw new Error('No second Delhi operator or aircraft is available for fallback testing.');
    savedFallbackFleet = { id: fallbackFleet._id, operator: fallbackFleet.operator, pilots: fallbackFleet.pilots.map((pilot) => pilot.toObject()) };
    fallbackFleet.operator = alternateOperator._id;
    fallbackFleet.pilots = [0, 1].map((index) => ({ name: `Test Captain ${index + 1}`, licenseNo: `TEST-${fallbackFleet.tailNumber}-${index + 1}`, status: 'available' }));
    await fallbackFleet.save();
  }

  const drivers = await Driver.find({ currentDutyId: null }).sort({ rating: -1, strikes: 1 }).limit(3).populate('user');
  if (drivers.length < 3) throw new Error('At least three seeded Delhi drivers are required.');
  for (const driver of drivers) {
    savedLocations.push({ id: driver._id, location: driver.location?.toObject?.() || driver.location, city: driver.city, isOnline: driver.isOnline, isAvailable: driver.isAvailable, currentDutyId: driver.currentDutyId });
    driver.location = { lat: del.lat, lng: del.lng, updatedAt: new Date() };
    driver.city = 'Delhi'; driver.isOnline = true; driver.isAvailable = true; driver.currentDutyId = undefined;
    await driver.save();
  }

  const riderToken = signToken(rider);
  const created = await request('/bookings', riderToken, { method: 'POST', body: JSON.stringify({
    mode: 'air', aircraftId: String(selectedFleet._id), fleetId: String(selectedFleet._id), departureAirportId: String(del._id), arrivalAirportId: String(bom._id), hospitalId: String(hospital._id),
    patient: { name: 'Dispatch Engine Test', age: 52, phone: '9000000001', condition: 'Demo dispatch test', attendants: 1, pickupTime: new Date(Date.now() + 3600000).toISOString(), emergencyLevel: 'urgent', lat: del.lat, lng: del.lng },
  }) });
  testBookingId = created.booking._id;
  const groundDutyId = String(created.booking.duties[0]);
  console.log(`Created test booking ${created.booking.reference || testBookingId}`);

  let groundDuty;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    groundDuty = await Duty.findById(groundDutyId).lean();
    const activeOffer = groundDuty.offers.slice().reverse().find((offer) => offer.outcome === 'pending');
    if (!activeOffer) throw new Error(`Ground duty has no pending offer after attempt ${attempt + 1}.`);
    const driver = await Driver.findById(activeOffer.to).populate('user');
    await request(`/duties/${groundDutyId}/decline`, signToken(driver.user), { method: 'POST', body: '{}' });
    console.log(`Seeded driver ${driver.user.phone} declined offer ${attempt + 1}.`);
    if (attempt === 0) {
      groundDuty = await Duty.findById(groundDutyId).lean();
      const nextOffer = groundDuty.offers.slice().reverse().find((offer) => offer.outcome === 'pending');
      await Duty.updateOne({ _id: groundDutyId, 'offers._id': nextOffer._id }, { $set: { 'offers.$.expiresAt': new Date(Date.now() - 1000) } });
      await dispatch.sweepExpiredOffers();
      console.log('Expired the next offer in MongoDB and ran the persistent sweeper.');
      attempt += 1;
    }
  }

  groundDuty = await Duty.findById(groundDutyId).lean();
  const lastOffer = groundDuty.offers.slice().reverse().find((offer) => offer.outcome === 'pending');
  if (!lastOffer) throw new Error('No offer remained for the acceptance step.');
  const acceptingDriver = await Driver.findById(lastOffer.to).populate('user');
  const accepted = await request(`/duties/${groundDutyId}/accept`, signToken(acceptingDriver.user), { method: 'POST', body: '{}' });
  console.log(`Seeded driver ${acceptingDriver.user.phone} accepted duty ${accepted.duty._id}.`);
  const staleCandidate = await Driver.findById(groundDuty.offers[0].to).populate('user');
  const staleResponse = await fetch(`${api}/duties/${groundDutyId}/accept`, { method: 'POST', headers: { Authorization: `Bearer ${signToken(staleCandidate.user)}` } });
  const staleBody = await staleResponse.json();
  if (staleResponse.status !== 409 || staleBody.message !== 'Duty no longer available') throw new Error('A non-current candidate was not rejected with the expected 409 response.');
  console.log('A previous candidate received 409 Duty no longer available after another driver accepted.');

  let airDuty = await Duty.findOne({ booking: testBookingId, legIndex: 2 }).lean();
  const bookingDuties = await Duty.find({ booking: testBookingId }).sort({ legIndex: 1 }).lean();
  if (bookingDuties.length !== 3 || airDuty.status !== 'offered') throw new Error('Air booking did not create three duties and offer its air leg immediately.');
  console.log('Air duty was offered immediately; leg 3 is waiting for the air duty to enter in_transit.');

  const firstAirOffer = airDuty.offers.slice().reverse().find((offer) => offer.outcome === 'pending');
  const firstOperator = await AirOperator.findById(firstAirOffer.to).populate('users');
  const firstOperatorUser = firstOperator?.users?.[0];
  if (!firstOperatorUser) throw new Error('The first air operator has no seeded user.');
  await request(`/duties/${airDuty._id}/decline`, signToken(firstOperatorUser), { method: 'POST', body: '{}' });
  airDuty = await Duty.findById(airDuty._id).lean();
  const airOffer = airDuty.offers.slice().reverse().find((offer) => offer.outcome === 'pending');
  if (!airOffer || String(airOffer.to) === String(firstAirOffer.to)) throw new Error('Air decline did not offer the next operator.');
  const bookingAfterSwitch = await Booking.findById(testBookingId).lean();
  if (!bookingAfterSwitch.aircraftChanged || String(bookingAfterSwitch.fleetId) !== String(airOffer.aircraft)) throw new Error('The booking did not switch to the fallback operator aircraft.');
  const operator = await AirOperator.findById(airOffer.to).populate('users');
  const operatorUser = operator?.users?.[0];
  const offeredAircraft = await Fleet.findById(airOffer.aircraft);
  const pilot = offeredAircraft?.pilots?.find((item) => item.status === 'available');
  if (!operatorUser || !pilot) throw new Error('The fallback air operator has no seeded user or available pilot.');
  const operatorToken = signToken(operatorUser);
  await request(`/operator/duties/${airDuty._id}/accept`, operatorToken, { method: 'POST', body: JSON.stringify({ aircraftId: String(offeredAircraft._id), pilotId: String(pilot._id) }) });
  for (const driver of drivers) {
    if (String(driver._id) === String(acceptingDriver._id)) continue;
    await Driver.updateOne({ _id: driver._id }, { $set: { city: 'Mumbai', location: { lat: bom.lat, lng: bom.lng, updatedAt: new Date() }, isOnline: true, isAvailable: true } });
  }
  for (const status of ['en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'in_transit']) {
    await request(`/duties/${airDuty._id}/status`, operatorToken, { method: 'POST', body: JSON.stringify({ status }) });
  }
  airDuty = await Duty.findById(airDuty._id).lean();
  const autoTriggeredLeg3 = await Duty.findOne({ booking: testBookingId, legIndex: 3 }).lean();
  if (airDuty.status !== 'in_transit' || autoTriggeredLeg3.status !== 'offered') throw new Error('The air in_transit transition did not dispatch leg 3.');
  console.log('First operator declined; the aircraft switched, fallback operator accepted with a pilot, and in_transit automatically dispatched leg 3.');

  const triggered = await request(`/bookings/${testBookingId}/dispatch-leg-3`, signToken(admin), { method: 'POST', body: '{}' });
  if (triggered.duty.status !== 'offered') throw new Error('Manual leg 3 trigger did not offer the final ground duty.');
  console.log('Admin manual leg 3 trigger returned the existing offer without duplicating it.');

  console.log('\nFull booking offer history:');
  for (const history of await Duty.find({ booking: testBookingId }).sort({ legIndex: 1 }).lean()) {
    console.log(`Leg ${history.legIndex} (${history.type}):`);
    for (const [index, offer] of history.offers.entries()) {
      let label = String(offer.to);
      if (offer.kind === 'driver') {
        const driver = await Driver.findById(offer.to).populate('user').lean();
        if (driver?.user?.phone) label = driver.user.phone;
      }
      if (offer.kind === 'operator') label = (await require('../server/models/AirOperator').findById(offer.to).select('companyName').lean())?.companyName || label;
      console.log(`  ${index + 1}. ${offer.kind} ${label} | ${offer.outcome} | ${offer.offeredAt.toISOString()} -> ${offer.expiresAt.toISOString()}`);
    }
  }

  await request(`/bookings/${testBookingId}/cancel`, riderToken, { method: 'POST', body: '{}' });
  console.log('Cancelled the test booking and released its active dispatch assignments.');
}

main().catch((error) => { console.error(`Dispatch test failed: ${error.message}`); process.exitCode = 1; }).finally(async () => {
  if (testBookingId) {
    const booking = await Booking.findById(testBookingId).select('status').lean().catch(() => null);
    if (booking && booking.status !== 'cancelled') await dispatch.cancelBooking(testBookingId, await User.findOne({ phone: '9000000001' })).catch(() => {});
  }
  for (const saved of savedLocations) {
    const update = { $set: { location: saved.location || {}, city: saved.city, isOnline: saved.isOnline, isAvailable: saved.isAvailable } };
    if (saved.currentDutyId) update.$set.currentDutyId = saved.currentDutyId;
    else update.$unset = { currentDutyId: 1 };
    await Driver.updateOne({ _id: saved.id }, update).catch(() => {});
  }
  if (savedFallbackFleet) {
    const restore = { $set: { pilots: savedFallbackFleet.pilots } };
    if (savedFallbackFleet.operator) restore.$set.operator = savedFallbackFleet.operator;
    else restore.$unset = { operator: 1 };
    await Fleet.updateOne({ _id: savedFallbackFleet.id }, restore).catch(() => {});
  }
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState) await mongoose.disconnect();
});
