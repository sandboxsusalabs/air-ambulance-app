const path = require('path');
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const assert = require('assert/strict');
const mongoose = require('../server/node_modules/mongoose');
const User = require('../server/models/User');
const Hospital = require('../server/models/Hospital');
const HospitalAccount = require('../server/models/HospitalAccount');
const Booking = require('../server/models/Booking');
const Duty = require('../server/models/Duty');
const Referral = require('../server/models/Referral');
const ReferralAudit = require('../server/models/ReferralAudit');
const ReferralAlert = require('../server/models/ReferralAlert');
const HospitalCapacity = require('../server/models/HospitalCapacity');
const Airport = require('../server/models/Airport');
const Fleet = require('../server/models/Fleet');
const AirOperator = require('../server/models/AirOperator');
const Quote = require('../server/models/Quote');
const { signToken } = require('../server/middleware/auth');

async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  process.env.JWT_SECRET ||= `referral-test-${Date.now()}`;
  await mongoose.connect(process.env.MONGO_URI);
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const basePhone = `8${String(Date.now()).slice(-8)}`;
  const cleanup = { users: [], hospitals: [], bookingIds: [], referralIds: [], airportIds: [], fleetIds: [], operatorIds: [], quoteIds: [] };
  let server;
  const referralService = require('../server/services/referralService');
  const originalCreateForBooking = referralService.createForBooking;
  try {
    const [hospitalA, hospitalB] = await Hospital.create([
      { name: `Referral Test Hospital A ${suffix}`, city: 'Chennai', state: 'Tamil Nadu', address: 'Test A', lat: 13, lng: 80 },
      { name: `Referral Test Hospital B ${suffix}`, city: 'Mumbai', state: 'Maharashtra', address: 'Test B', lat: 19, lng: 72 },
    ]);
    cleanup.hospitals.push(hospitalA._id, hospitalB._id);
    const [rider, staffA, staffB, admin] = await User.create([
      { phone: `${basePhone}1`, name: 'Referral Rider', role: 'rider' },
      { phone: `${basePhone}2`, name: 'Hospital A Staff', role: 'hospital' },
      { phone: `${basePhone}3`, name: 'Hospital B Staff', role: 'hospital' },
      { phone: `${basePhone}4`, name: 'Referral Admin', role: 'admin' },
    ]);
    cleanup.users.push(rider._id, staffA._id, staffB._id, admin._id);
    await HospitalAccount.create([{ user: staffA._id, hospital: hospitalA._id }, { user: staffB._id, hospital: hospitalB._id }]);
    const demoHospitalUser = await User.findOne({ phone: '9000000005', role: 'hospital' });
    const demoHospitalAccount = demoHospitalUser && await HospitalAccount.findOne({ user: demoHospitalUser._id, active: true }).lean();
    const demoHospital = demoHospitalAccount && await Hospital.findById(demoHospitalAccount.hospital).lean();
    assert.ok(demoHospitalUser && demoHospital, 'run the hospital seed so demo login 9000000005 is available');
    const makeBooking = async (hospital, idSuffix) => {
      const booking = await Booking.create({
        rider: rider._id, type: 'instant', mode: 'ground', hospital: hospital._id,
        patient: { name: 'Referral Test Patient', age: 42, gender: 'female', phone: '9876543210', condition: 'Referral Test Patient has a cardiac condition; call 9876543210.', attendants: 1, pickupTime: new Date(), emergencyLevel: 'urgent', lat: 13.01, lng: 80.01 },
        journeyStages: [{ type: 'ground-transfer', origin: `Test pickup ${idSuffix}`, destination: hospital.name, distance: 14, time: 35, cost: 1200 }], totalCost: 1200,
      });
      cleanup.bookingIds.push(booking._id);
      return booking;
    };
    const booking = await makeBooking(hospitalA, 'A');
    const referral = await referralService.createForBooking(booking._id);
    cleanup.referralIds.push(referral._id);
    assert.ok(referral);
    assert.equal(referral.patientSummary.urgency, 'urgent');
    assert.equal(referral.patientSummary.ageBand, '40–64');
    const stored = JSON.stringify(referral.toObject());
    assert.equal(stored.includes('Referral Test Patient'), false, 'patient name is absent before acceptance');
    assert.equal(stored.includes('9876543210'), false, 'patient phone is absent before acceptance');
    assert.equal(referral.responseTargetMinutes, 15);
    const demoBooking = await makeBooking(demoHospital, 'DEMO');
    const demoReferral = await referralService.createForBooking(demoBooking._id);
    cleanup.referralIds.push(demoReferral._id);
    const unlinkedHospital = await Hospital.create({ name: `Referral Unlinked Hospital ${suffix}`, city: 'Pune', state: 'Maharashtra', address: 'Unlinked', lat: 18, lng: 73 });
    cleanup.hospitals.push(unlinkedHospital._id);
    const unlinkedBooking = await makeBooking(unlinkedHospital, 'UNLINKED');
    assert.equal(await referralService.createForBooking(unlinkedBooking._id), null, 'hospital without an account receives no referral');
    assert.equal(await Referral.exists({ booking: unlinkedBooking._id }), null);

    const bookingMoreInfo = await makeBooking(hospitalA, 'MORE');
    const moreInfoReferral = await referralService.createForBooking(bookingMoreInfo._id);
    cleanup.referralIds.push(moreInfoReferral._id);
    const bookingDecline = await makeBooking(hospitalA, 'DECLINE');
    const declineReferral = await referralService.createForBooking(bookingDecline._id);
    cleanup.referralIds.push(declineReferral._id);

    const { app } = require('../server/index');
    server = app.listen(0);
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const tokens = { rider: signToken(rider), hospitalA: signToken(staffA), hospitalB: signToken(staffB), hospitalDemo: signToken(demoHospitalUser), admin: signToken(admin) };
    const request = async (url, token, method = 'GET', body) => {
      const response = await fetch(`${base}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, data: await response.json() };
    };

    const inboxA = await request('/api/hospital/referrals', tokens.hospitalA);
    assert.equal(inboxA.status, 200); assert.ok(inboxA.data.referrals.some((row) => String(row._id) === String(referral._id)));
    const inboxB = await request('/api/hospital/referrals', tokens.hospitalB);
    assert.equal(inboxB.status, 200); assert.equal(inboxB.data.referrals.some((row) => String(row._id) === String(referral._id)), false);
    const demoInbox = await request('/api/hospital/referrals', tokens.hospitalDemo);
    assert.equal(demoInbox.status, 200); assert.ok(demoInbox.data.referrals.some((row) => String(row._id) === String(demoReferral._id)), 'demo hospital login 9000000005 receives its referral');
    const demoResponse = await request(`/api/hospital/referrals/${demoReferral._id}/respond`, tokens.hospitalDemo, 'POST', { action: 'accept' });
    assert.equal(demoResponse.status, 200); assert.equal(demoResponse.data.referral.status, 'accepted');
    const wrongRead = await request(`/api/hospital/referrals/${referral._id}`, tokens.hospitalB);
    assert.equal(wrongRead.status, 404, 'another hospital cannot view the referral');
    const wrongResponse = await request(`/api/hospital/referrals/${referral._id}/respond`, tokens.hospitalB, 'POST', { action: 'accept' });
    assert.equal(wrongResponse.status, 404, 'another hospital cannot respond');
    const noReason = await request(`/api/hospital/referrals/${declineReferral._id}/respond`, tokens.hospitalA, 'POST', { action: 'decline' });
    assert.equal(noReason.status, 400, 'decline requires a reason');

    const detail = await request(`/api/hospital/referrals/${referral._id}`, tokens.hospitalA);
    assert.equal(detail.status, 200);
    const beforeAccept = JSON.stringify(detail.data.referral);
    assert.equal(beforeAccept.includes('Referral Test Patient'), false);
    assert.equal(beforeAccept.includes('9876543210'), false);
    assert.equal(await HospitalCapacity.exists({ hospital: hospitalA._id }), null, 'availability is not needed for a referral decision');
    const accepted = await request(`/api/hospital/referrals/${referral._id}/respond`, tokens.hospitalA, 'POST', { action: 'accept' });
    assert.equal(accepted.status, 200); assert.equal(accepted.data.referral.status, 'accepted');
    assert.equal(accepted.data.referral.acceptedPatientDetails.patientName, 'Referral Test Patient');
    assert.equal(accepted.data.referral.acceptedPatientDetails.attendantContact, '9876543210');
    assert.match(accepted.data.note, /Clinical acceptance remains the hospital's responsibility/);
    const revealLogs = await ReferralAudit.find({ referral: referral._id, action: 'patient_details_revealed' }).lean();
    assert.equal(revealLogs.length, 1, 'acceptance records the disclosure once');
    assert.equal(await ReferralAudit.countDocuments({ referral: referral._id, action: 'patient_details_viewed' }), 1, 'hospital detail view is audit logged');
    await assert.rejects(async () => ReferralAudit.updateOne({ _id: revealLogs[0]._id }, { $set: { action: 'created' } }), /read only/i);

    const moreInfo = await request(`/api/hospital/referrals/${moreInfoReferral._id}/respond`, tokens.hospitalA, 'POST', { action: 'more_info', note: 'Please confirm the latest vital signs.' });
    assert.equal(moreInfo.status, 200); assert.equal(moreInfo.data.referral.status, 'more_info_requested');
    const riderReply = await request(`/api/referrals/${moreInfoReferral._id}/messages`, tokens.rider, 'POST', { text: 'Vitals are stable.' });
    assert.equal(riderReply.status, 201); assert.equal((await Referral.findById(moreInfoReferral._id).lean()).status, 'sent');
    const declined = await request(`/api/hospital/referrals/${declineReferral._id}/respond`, tokens.hospitalA, 'POST', { action: 'decline', reason: 'specialty_unavailable', note: 'No cardiac team today.' });
    assert.equal(declined.status, 200); assert.equal(declined.data.referral.status, 'declined');

    const overdueBooking = await makeBooking(hospitalA, 'OVERDUE');
    const overdueReferral = await referralService.createForBooking(overdueBooking._id);
    cleanup.referralIds.push(overdueReferral._id);
    await Referral.updateOne({ _id: overdueReferral._id }, { $set: { responseDueAt: new Date(Date.now() - 1000) } });
    const riderStatus = await request(`/api/referrals/booking/${overdueBooking._id}`, tokens.rider);
    assert.equal(riderStatus.status, 200); assert.equal(riderStatus.data.referral.status, 'expired');
    assert.ok(await ReferralAudit.exists({ referral: overdueReferral._id, action: 'status_changed', 'details.to': 'expired' }));

    const fareDenied = await request('/api/fare/estimate', tokens.hospitalA, 'POST', {});
    assert.equal(fareDenied.status, 403, 'hospital token cannot access fare data');
    const quoteDenied = await request('/api/quotes/admin', tokens.hospitalA);
    assert.equal(quoteDenied.status, 403, 'hospital token cannot access quotes');
    assert.equal((await request('/api/admin/pricing-rules', tokens.hospitalA)).status, 403, 'hospital token cannot access operator pricing');
    assert.equal((await request('/api/bookings', tokens.hospitalA)).status, 403, 'hospital token cannot list booking or patient data');

    referralService.createForBooking = async () => { throw new Error('simulated referral storage failure'); };
    const bookingStillSucceeds = await request('/api/bookings', tokens.rider, 'POST', {
      patient: { name: 'Fail Safe Patient', age: 39, gender: 'male', phone: '9998887776', condition: 'Test condition', lat: 13.02, lng: 80.02, attendants: 1, pickupTime: new Date().toISOString(), emergencyLevel: 'urgent' },
      mode: 'ground', type: 'instant', hospitalId: String(hospitalA._id), distanceKm: 8, durationMinutes: 22,
    });
    referralService.createForBooking = originalCreateForBooking;
    assert.equal(bookingStillSucceeds.status, 201, 'booking succeeds when referral creation fails');
    cleanup.bookingIds.push(bookingStillSucceeds.data.booking._id);
    assert.equal(await Referral.exists({ booking: bookingStillSucceeds.data.booking._id }), null);

    const bookingBody = (type, scheduledFor) => ({
      patient: { name: `Trigger ${type} Patient`, age: 39, gender: 'male', phone: '9776655443', condition: 'Test cardiac condition', lat: 13.02, lng: 80.02, attendants: 1, pickupTime: scheduledFor || new Date().toISOString(), emergencyLevel: 'urgent' },
      mode: 'ground', type, ...(scheduledFor ? { scheduledFor } : {}), hospitalId: String(hospitalA._id), distanceKm: 8, durationMinutes: 22,
    });
    const instantBooking = await request('/api/bookings', tokens.rider, 'POST', bookingBody('instant'));
    assert.equal(instantBooking.status, 201); cleanup.bookingIds.push(instantBooking.data.booking._id);
    const instantReferral = await Referral.findOne({ booking: instantBooking.data.booking._id }).lean();
    assert.ok(instantReferral, 'instant booking triggers a referral'); cleanup.referralIds.push(instantReferral._id);
    const scheduledFor = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    const scheduledBooking = await request('/api/bookings', tokens.rider, 'POST', bookingBody('scheduled', scheduledFor));
    assert.equal(scheduledBooking.status, 201); cleanup.bookingIds.push(scheduledBooking.data.booking._id);
    const scheduledReferral = await Referral.findOne({ booking: scheduledBooking.data.booking._id }).lean();
    assert.ok(scheduledReferral, 'scheduled booking triggers a referral'); cleanup.referralIds.push(scheduledReferral._id);

    const airportPrefix = `Q${String(Date.now()).slice(-2)}`;
    const [originAirport, arrivalAirport] = await Airport.create([
      { name: `Referral Origin (${airportPrefix})`, code: airportPrefix, city: 'Chennai', lat: 13, lng: 80 },
      { name: `Referral Arrival (${airportPrefix})`, code: `Z${airportPrefix.slice(1)}`, city: 'Mumbai', lat: 19, lng: 72 },
    ]);
    cleanup.airportIds.push(originAirport._id, arrivalAirport._id);
    const [quoteOperatorUser] = await User.create([{ phone: `${basePhone}5`, name: 'Referral Operator', role: 'operator' }]);
    cleanup.users.push(quoteOperatorUser._id);
    const quoteOperator = await AirOperator.create({ companyName: `Referral Test Operator ${suffix}`, city: 'Chennai', contactPhone: quoteOperatorUser.phone, baseAirports: [originAirport._id], users: [quoteOperatorUser._id] });
    cleanup.operatorIds.push(quoteOperator._id);
    const quoteFleet = await Fleet.create({ tailNumber: `REF-${String(Date.now()).slice(-6)}`, aircraftType: 'Referral Test Aircraft', model: 'Test Jet', baseAirport: originAirport._id, capacity: 2, cruiseSpeed: 400, pricePerKm: 1, equipment: [], facilities: [] });
    cleanup.fleetIds.push(quoteFleet._id);
    const acceptedQuote = await Quote.create({
      requestRef: `REF-${suffix}`, rider: rider._id, operator: quoteOperator._id, fleet: quoteFleet._id, status: 'quoted', validUntil: new Date(Date.now() + 60 * 60 * 1000), customerTotal: 1200, operatorCharge: 1000,
      mission: { patient: { name: 'Quote Referral Patient', age: 52, gender: 'female', phone: '9665544332', condition: 'Cardiac transport', attendants: 1, pickupTime: new Date(), emergencyLevel: 'urgent', lat: 13.1, lng: 80.1 }, mode: 'air', type: 'instant', hospital: hospitalA._id, fleet: quoteFleet._id, tailNumber: quoteFleet.tailNumber, journeyStages: [
        { type: 'ground-pickup', origin: 'Patient pickup', destination: originAirport.name, distance: 5, time: 15, cost: 100 },
        { type: 'air-transfer', origin: originAirport.name, destination: arrivalAirport.name, distance: 400, time: 60, cost: 900 },
        { type: 'ground-hospital', origin: arrivalAirport.name, destination: hospitalA.name, distance: 4, time: 12, cost: 200 },
      ], airports: { departure: { name: originAirport.name, code: originAirport.code, lat: originAirport.lat, lng: originAirport.lng }, arrival: { name: arrivalAirport.name, code: arrivalAirport.code, lat: arrivalAirport.lat, lng: arrivalAirport.lng } } },
    });
    cleanup.quoteIds.push(acceptedQuote._id);
    const quoteResponse = await request(`/api/quotes/${acceptedQuote._id}/accept`, tokens.rider, 'POST', {});
    assert.equal(quoteResponse.status, 200); cleanup.bookingIds.push(quoteResponse.data.booking);
    const quoteReferral = await Referral.findOne({ booking: quoteResponse.data.booking }).lean();
    assert.ok(quoteReferral, 'accepting a quote for a hospital with an account creates a referral');
    assert.equal(String(quoteReferral.quote), String(acceptedQuote._id)); cleanup.referralIds.push(quoteReferral._id);

    console.log('Referral checks passed: seeded demo account, instant/scheduled and accepted-quote triggers, no-account skip, minimum-data privacy, tenant isolation, reason validation, accepted-only disclosure and audit, availability independence, messages, overdue expiry, fare/quote access denial, and booking failure isolation.');
  } finally {
    referralService.createForBooking = originalCreateForBooking;
    if (server) await new Promise((resolve) => server.close(resolve));
    if (cleanup.referralIds.length) {
      await ReferralAudit.deleteMany({ referral: { $in: cleanup.referralIds } });
      await ReferralAlert.deleteMany({ referral: { $in: cleanup.referralIds } });
      await Referral.deleteMany({ _id: { $in: cleanup.referralIds } });
    }
    if (cleanup.bookingIds.length) { await Duty.deleteMany({ booking: { $in: cleanup.bookingIds } }); await Booking.deleteMany({ _id: { $in: cleanup.bookingIds } }); }
    if (cleanup.quoteIds.length) await Quote.deleteMany({ _id: { $in: cleanup.quoteIds } });
    if (cleanup.operatorIds.length) await AirOperator.deleteMany({ _id: { $in: cleanup.operatorIds } });
    if (cleanup.fleetIds.length) await Fleet.deleteMany({ _id: { $in: cleanup.fleetIds } });
    if (cleanup.airportIds.length) await Airport.deleteMany({ _id: { $in: cleanup.airportIds } });
    if (cleanup.hospitals.length) await HospitalCapacity.deleteMany({ hospital: { $in: cleanup.hospitals } });
    if (cleanup.users.length) await HospitalAccount.deleteMany({ user: { $in: cleanup.users } });
    if (cleanup.users.length) await User.deleteMany({ _id: { $in: cleanup.users } });
    if (cleanup.hospitals.length) await Hospital.deleteMany({ _id: { $in: cleanup.hospitals } });
    await mongoose.disconnect();
  }
}

run().catch((error) => { console.error(`Referral test failed: ${error.stack || error.message}`); process.exitCode = 1; });
