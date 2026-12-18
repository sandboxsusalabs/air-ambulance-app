const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const User = require('../models/User');
const HospitalAccount = require('../models/HospitalAccount');
const HospitalProfile = require('../models/HospitalProfile');
const HospitalCapacity = require('../models/HospitalCapacity');

const accounts = [
  { phone: '9000000005', name: 'Demo Hospital Admin', hospitalName: 'Apollo Hospitals, Greams Road', city: 'Chennai' },
  { phone: '9000002101', name: 'Delhi Hospital Admin', hospitalName: 'All India Institute of Medical Sciences', city: 'Delhi' },
  { phone: '9000002102', name: 'Mumbai Hospital Admin', hospitalName: 'Kokilaben Dhirubhai Ambani Hospital', city: 'Mumbai' },
  { phone: '9000002103', name: 'Bangalore Hospital Admin', hospitalName: 'Manipal Hospital, Old Airport Road', city: 'Bangalore' },
  { phone: '9000002104', name: 'Hyderabad Hospital Admin', hospitalName: 'Yashoda Hospitals, Somajiguda', city: 'Hyderabad' },
  { phone: '9000002105', name: 'Kolkata Hospital Admin', hospitalName: 'Apollo Multispeciality Hospitals', city: 'Kolkata' },
];
const profileFor = (hospital) => ({
  legalName: `${hospital.name} Private Limited`, registrationNumber: `HOSP-${String(hospital.city).slice(0, 3).toUpperCase()}-2026`,
  address: hospital.address, contactPersons: [{ name: 'Hospital Coordination Desk', phone: hospital.phone, role: 'Receiving coordinator' }],
  specialties: hospital.specialties || [], servicesOffered: ['Emergency receiving', 'Critical care', 'Diagnostics'],
  receivingCapabilities: { icu: true, cathLab: /Chennai|Mumbai|Delhi/i.test(hospital.city), trauma: true, neuroSurgery: /Delhi|Chennai/i.test(hospital.city), helipad: /Mumbai|Chennai/i.test(hospital.city) },
});

async function seedHospitalPortal() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  await mongoose.connect(process.env.MONGO_URI);
  const now = new Date();
  for (let index = 0; index < accounts.length; index += 1) {
    const item = accounts[index];
    const hospital = await Hospital.findOne({ name: item.hospitalName, city: item.city }).lean();
    if (!hospital) throw new Error(`Seed hospital not found: ${item.hospitalName} (${item.city}). Run the main seed first.`);
    let user = await User.findOne({ phone: item.phone });
    if (user && user.role !== 'hospital') throw new Error(`Phone ${item.phone} already belongs to a non-hospital account; refusing to alter it.`);
    if (!user) user = await User.create({ phone: item.phone, name: item.name, role: 'hospital' });
    await HospitalAccount.updateOne({ user: user._id, hospital: hospital._id }, { $setOnInsert: { user: user._id, hospital: hospital._id, roleInOrg: 'admin', active: true } }, { upsert: true });
    await HospitalProfile.updateOne({ hospital: hospital._id }, { $setOnInsert: { hospital: hospital._id, ...profileFor(hospital) } }, { upsert: true });
    if (!await HospitalCapacity.exists({ hospital: hospital._id })) {
      const stale = index === 3 || index === 4;
      const unknown = index === 5;
      await HospitalCapacity.create({ hospital: hospital._id, generalBeds: 24 + index * 5, icuBeds: 5 + index, ventilatorBeds: 2 + (index % 3), specialties: { cardiac: index % 2 === 0, neuro: true, trauma: true }, notes: stale ? 'Sample availability for the portal demo.' : '', updatedBy: user._id, updatedAt: stale || unknown ? new Date(now.getTime() - 8 * 60 * 60 * 1000) : new Date(now.getTime() - index * 25 * 60000), validUntil: stale || unknown ? new Date(now.getTime() - 2 * 60 * 60 * 1000) : new Date(now.getTime() + 6 * 60 * 60 * 1000 - index * 25 * 60000) });
    }
  }
  const rows = await HospitalAccount.find({ user: { $in: await User.find({ phone: { $in: accounts.map((item) => item.phone) } }).distinct('_id') } }).populate('user', 'phone').populate('hospital', 'name city').lean();
  const profiles = await HospitalProfile.find({ hospital: { $in: rows.map((row) => row.hospital?._id).filter(Boolean) } }).lean();
  const statusByHospital = new Map(profiles.map((profile) => [String(profile.hospital), profile.verificationStatus]));
  console.log('Hospital logins (OTP 123456):');
  for (const row of rows) console.log(`${row.user.phone} | ${row.hospital.name} | ${row.hospital.city} | ${statusByHospital.get(String(row.hospital._id)) || 'pending'}`);
  console.log('Hospital portal accounts ready (OTP 123456). Capacity samples: 3 fresh, 2 stale, 1 unknown.');
}

seedHospitalPortal().catch((error) => { console.error(`Hospital portal seed failed: ${error.message}`); process.exitCode = 1; }).finally(async () => { if (mongoose.connection.readyState !== 0) await mongoose.disconnect(); });
