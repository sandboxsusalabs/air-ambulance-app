const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const { GridFSBucket } = require('mongodb');
const AirOperator = require('../models/AirOperator');
const Fleet = require('../models/Fleet');
require('../models/Airport');
const AircraftPositionReport = require('../models/AircraftPositionReport');
const OperatorDocument = require('../models/OperatorDocument');

async function putPdf(bucket, id, name, bytes) { await new Promise((resolve, reject) => { const stream = bucket.openUploadStreamWithId(id, name, { contentType: 'application/pdf' }); stream.on('error', reject); stream.on('finish', resolve); stream.end(bytes); }); }
async function run() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required.');
  await mongoose.connect(process.env.MONGO_URI);
  // The compliance block is an optional database setting; this seed never enables it.
  const demos = await AirOperator.find({ companyName: { $in: ['AeroMed India', 'SkyCare Aviation'] } }).sort({ companyName: 1 }).lean();
  const extras = demos.length >= 2 ? [] : await AirOperator.find({ _id: { $nin: demos.map((operator) => operator._id) } }).sort({ createdAt: 1 }).limit(2 - demos.length).lean();
  const operators = [...demos, ...extras].slice(0, 2);
  const fleet = await Fleet.find({ operator: { $in: operators.map((o) => o._id) } }).populate('baseAirport', 'name code lat lng').lean();
  const now = new Date();
  for (const [i, aircraft] of fleet.slice(0, 3).entries()) {
    if (!await AircraftPositionReport.exists({ fleet: aircraft._id, note: 'OPR-004 demo seed' })) await AircraftPositionReport.create({ fleet: aircraft._id, operator: aircraft.operator, kind: i % 2 ? 'current' : 'base', airport: aircraft.baseAirport?._id || null, lat: aircraft.baseAirport?.lat, lng: aircraft.baseAirport?.lng, label: aircraft.baseAirport ? `${aircraft.baseAirport.name} (${aircraft.baseAirport.code})` : 'Demo seeded position', source: 'manual', at: new Date(now.getTime() - (i ? 13 : 1) * 3600000), validUntil: new Date(now.getTime() + (i ? -1 : 11) * 3600000), note: 'OPR-004 demo seed' });
  }
  if (operators.length < 2) console.warn('Two seeded operators are needed to create both compliance examples; position reports were added where possible.');
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  const bucket = new GridFSBucket(mongoose.connection.db, { bucketName: 'operatorDocuments' });
  const aeroMed = demos.find((operator) => operator.companyName === 'AeroMed India');
  const examples = operators.length >= 2 ? [
    { operator: aeroMed || operators[0], docs: [{ type: 'operating_permit', title: 'Demo operating permit', days: 800, status: 'approved' }, { type: 'insurance', title: 'Demo insurance certificate', days: 800, status: 'approved' }] },
    { operator: operators[1], docs: [{ type: 'insurance', title: 'Demo expiring insurance', days: 20, status: 'approved' }, { type: 'airworthiness', title: 'Demo expired airworthiness certificate', days: -10, status: 'expired' }] },
  ] : [];
  for (const example of examples) for (const item of example.docs) {
    if (example.operator.companyName === 'AeroMed India') {
      const existing = await OperatorDocument.findOne({ operator: example.operator._id, title: item.title, issuer: 'Demo seed' });
      if (existing) {
        existing.type = item.type; existing.aircraft = null; existing.status = 'approved'; existing.expiresAt = new Date(now.getTime() + 800 * 86400000); existing.issuedAt = now; await existing.save(); continue;
      }
    } else if (await OperatorDocument.exists({ operator: example.operator._id, title: item.title })) continue;
    const fileId = new mongoose.Types.ObjectId(); await putPdf(bucket, fileId, `demo-${fileId}.pdf`, pdf);
    const file = { fileId, fileName: `${item.title}.pdf`, mimeType: 'application/pdf', sizeBytes: pdf.length, sha256: require('crypto').createHash('sha256').update(pdf).digest('hex'), scanStatus: 'not_scanned' };
    await OperatorDocument.create({ operator: example.operator._id, type: item.type, title: item.title, issuer: 'Demo seed', issuedAt: now, expiresAt: new Date(now.getTime() + item.days * 86400000), status: item.status, file, versions: [file] });
  }
  console.log(`Operator portal seed added position reports and document samples for ${examples.length} demo operators.`);
}
run().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
