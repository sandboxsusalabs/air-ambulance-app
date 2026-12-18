const assert = require('node:assert/strict');
const mongoose = require('../server/node_modules/mongoose');
mongoose.set('bufferCommands', false);
const missionConfig = require('../server/config/missionTypes');
const Booking = require('../server/models/Booking');
const Quote = require('../server/models/Quote');
const LocationChange = require('../server/models/LocationChange');
const Duty = require('../server/models/Duty');
const pickupRules = require('../server/config/pickupChange');

async function rejects(promise, message) { await assert.rejects(promise, (error) => error.status === 400 && error.message.includes(message)); }
async function main() {
  const types = missionConfig.missionTypes;
  assert.equal(types.find((item) => item.key === 'remote_evacuation').enabled, false);
  await rejects(missionConfig.validateMission('remote_evacuation', {}), 'unavailable');
  await rejects(missionConfig.validateMission('made_up', {}), 'unknown');
  await rejects(missionConfig.validateMission('hospital_to_hospital', {}), 'Referring hospital');
  await rejects(missionConfig.validateMission('home_to_hospital', {}), 'Access notes');
  await rejects(missionConfig.validateMission('scene_to_hospital', {}), 'Scene or landing-site');
  await rejects(missionConfig.validateMission('hospital_to_hospital', { referringHospital: 'City Hospital', referringDoctor: 'Dr Rao', referringDoctorPhone: 'bad', receivingHospitalInformed: 'yes' }), 'valid phone');
  const validated = await missionConfig.validateMission('hospital_to_hospital', { referringHospital: ' City Hospital ', referringDoctor: ' Dr Rao ', referringDoctorPhone: '+91 98765 43210', receivingHospitalInformed: 'yes' });
  assert.equal(validated.missionDetails.referringHospital, 'City Hospital');
  assert.equal((await missionConfig.validateMission('other', { details: 'Complex mission' })).needsOpsReview, true);
  assert.equal((await missionConfig.validateMission(undefined, {}, { allowMissing: true })).missionType, undefined);

  for (const schema of [Booking.schema, Quote.schema]) {
    assert.ok(schema.path('missionType'), 'missionType must be an optional stored field');
    assert.ok(schema.path('missionDetails'), 'missionDetails must be an optional stored field');
  }
  assert.ok(LocationChange.schema.path('decisionFor'), 'review decisions are separate append-only records');
  assert.equal(pickupRules.maxChanges, 3);
  assert.equal(Duty.schema.path('status').enumValues.includes('patient_onboard'), true);
  assert.equal(types.find((item) => item.key === 'scene_to_hospital').warnings[0], 'Aircraft may not be able to land at the scene. The operator will confirm the landing site and ground transfer.');
  console.log('Booking options validation checks passed. API/database dispatch scenarios require the seeded integration environment.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
