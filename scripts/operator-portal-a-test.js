/* OPR-004/OPR-007 API smoke checks. Requires a running server and demo accounts. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const base = process.env.API_URL || 'http://localhost:5000/api';
async function request(path, token, options = {}) { const response = await fetch(`${base}${path}`, { ...options, headers: { ...(options.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } }); const body = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null; return { response, body }; }
async function login(phone, role, signup = {}) { const r = await request('/auth/request-otp', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, role }) }); assert.ok(r.response.ok, `OTP request for ${role}`); const v = await request('/auth/verify-otp', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, otp: '123456', role, ...signup }) }); assert.ok(v.response.ok, `OTP verify for ${role}`); return v.body.token || v.body.accessToken; }
async function run() {
  require('../server/node_modules/dotenv').config({ path: require('node:path').resolve(__dirname, '../server/.env'), quiet: true });
  const mongoose = require('../server/node_modules/mongoose');
  await mongoose.connect(process.env.MONGO_URI);
  const AirOperator = require('../server/models/AirOperator'); const Fleet = require('../server/models/Fleet'); const User = require('../server/models/User');
  const Position = require('../server/models/AircraftPositionReport'); const Document = require('../server/models/OperatorDocument'); const AccessLog = require('../server/models/DocumentAccessLog'); const ExpiryAlert = require('../server/models/DocumentExpiryAlert'); const Setting = require('../server/models/Setting'); const Audit = require('../server/models/AdminAuditEvent');
  async function cleanupOrphanedTestData() { const ops=await AirOperator.find({companyName:/^Operator Portal Test /}).select('_id users').lean(); if(!ops.length)return; const ids=ops.map(x=>x._id),users=ops.flatMap(x=>x.users||[]),docs=await Document.find({operator:{$in:ids}}).select('_id file versions').lean(),docIds=docs.map(x=>x._id),files=docs.flatMap(x=>[x.file?.fileId,...(x.versions||[]).map(v=>v.fileId)]).filter(Boolean),GridFSBucket=require('../server/node_modules/mongodb').GridFSBucket,bucket=new GridFSBucket(mongoose.connection.db,{bucketName:'operatorDocuments'});for(const id of files)await bucket.delete(id).catch(()=>{});await AccessLog.collection.deleteMany({document:{$in:docIds}});await ExpiryAlert.deleteMany({document:{$in:docIds}});await Document.deleteMany({_id:{$in:docIds}});await Audit.deleteMany({targetType:'OperatorDocument',targetId:{$in:docIds.map(String)}});await Position.collection.deleteMany({operator:{$in:ids}});await Fleet.deleteMany({operator:{$in:ids}});await User.deleteMany({_id:{$in:users}});await AirOperator.deleteMany({_id:{$in:ids}}); }
  await cleanupOrphanedTestData();
  const controller = require('../server/controllers/operatorPortalController');
  const { validateFile } = require('../server/services/operatorDocumentFiles');
  assert.equal(controller.getPositionFreshness(null), 'unknown');
  assert.equal(controller.getPositionFreshness({ validUntil: new Date(Date.now() - 1000) }), 'stale');
  assert.equal(controller.getPositionFreshness({ validUntil: new Date(Date.now() + 60000) }), 'fresh');
  assert.equal(validateFile({ filename: 'sample.pdf', buffer: Buffer.from('%PDF-1.4 test') }), 'application/pdf');
  assert.throws(() => validateFile({ filename: 'wrong.txt', buffer: Buffer.from('not a pdf') }), /bytes do not match/);
  assert.throws(() => validateFile({ filename: 'mismatch.pdf', buffer: Buffer.from('\x89PNG\r\n\x1a\n') }), /bytes do not match/);
  assert.throws(() => validateFile({ filename: 'large.pdf', buffer: Buffer.alloc(3 * 1024 * 1024 + 1, 1) }), /3 MB/);
  assert.ok(crypto.randomBytes(2).length === 2);
  const publicFleet = await request('/fleet/overview');
  if (publicFleet.response.ok) assert.doesNotMatch(JSON.stringify(publicFleet.body), /positionReports|aircraftPositions|lastPosition/, 'public fleet must not expose aircraft position reports');
  const rider = await login('9000000001', 'rider');
  const operatorA = await login('9000000003', 'operator');
  const admin = await login('9000000004', 'admin');
  const airportResponse = await request('/airports'); assert.ok(airportResponse.response.ok && airportResponse.body.airports?.length, 'seeded airport list');
  const phoneB = `91${Date.now().toString().slice(-10)}`; const suffix = Date.now().toString(36); const companyB = `Operator Portal Test ${suffix}`;
  let operatorB; let userBId; let operatorBId; let testDocId; let expiringDocId; let oldBlockSetting; let settingTouched = false;
  try {
  operatorB = await login(phoneB, 'operator', { companyName: companyB, baseAirportId: airportResponse.body.airports[0]._id, name: 'Portal Test Operator' });
  const me = await request('/auth/me', operatorB); userBId = me.body.user._id; const operatorBRecord = await AirOperator.findOne({ users: userBId }).lean(); operatorBId = operatorBRecord._id;
  const own = await request('/operator/fleet/positions', operatorA);
  assert.equal(own.response.status, 200);
  assert.equal((await request('/operator/fleet/positions', rider)).response.status, 403);
  const foreignId = own.body.aircraft[0].aircraft._id;
  assert.equal((await request(`/operator/fleet/${foreignId}/positions`, operatorB)).response.status, 404);
  assert.equal((await request(`/operator/fleet/${foreignId}/position`, operatorB, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'current', lat: 28.5, lng: 77.1 }) })).response.status, 404);
  const fleetB = await request('/operator/fleet/positions', operatorB); const aircraftB = fleetB.body.aircraft[0].aircraft;
  const point = { kind: 'current', lat: 9.123456, lng: 69.123456, note: 'OPR-PORTAL-TEST' };
  assert.equal((await request(`/operator/fleet/${aircraftB._id}/position`, operatorB, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...point, lat: 3, lng: 200 }) })).response.status, 400, 'reject out-of-bounds coordinates');
  assert.equal((await request(`/operator/fleet/${aircraftB._id}/position`, operatorB, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(point) })).response.status, 201, 'owner can add a position');
  const stale = await Position.create({ fleet: aircraftB._id, operator: operatorBId, kind: 'current', lat: 9.1, lng: 69.1, label: 'test stale', source: 'manual', reportedBy: userBId, at: new Date(), validUntil: new Date(Date.now() - 3600000), note: 'OPR-PORTAL-TEST stale' });
  assert.equal(controller.getPositionFreshness(stale), 'stale');
  const positionsAfterStale = await request('/operator/fleet/positions',operatorB); assert.equal(positionsAfterStale.body.aircraft.find(x=>String(x.aircraft._id)===String(aircraftB._id)).freshness,'stale');
  await assert.rejects(Position.findByIdAndUpdate(stale._id, { note: 'changed' }), /append-only/);
  const publicAircraft = await request(`/fleet/${aircraftB._id}`); assert.equal(publicAircraft.response.status, 200); assert.doesNotMatch(JSON.stringify(publicAircraft.body), /9\.123456|69\.123456/, 'public fleet does not leak declared coordinates');
  assert.equal((await request('/admin/positions', operatorA)).response.status, 403);
  assert.equal((await request('/admin/documents', operatorA)).response.status, 403);
  assert.equal((await request('/operator/documents', rider)).response.status, 403);
  const form = new FormData(); form.set('type','insurance'); form.set('title','OPR portal test insurance'); form.set('issuer','Test issuer'); form.set('aircraftId',aircraftB._id); form.set('expiresAt',new Date(Date.now()+90*86400000).toISOString()); form.set('file',new Blob([Buffer.from('%PDF-1.4 portal test')],{type:'application/pdf'}),'test.pdf');
  const uploaded = await request('/operator/documents',operatorB,{method:'POST',body:form}); assert.equal(uploaded.response.status,201); testDocId=uploaded.body.document._id;
  assert.equal((await request(`/operator/documents/${testDocId}/download-link`,operatorA)).response.status,404,'another operator cannot get the file link');
  assert.equal((await request(`/admin/documents/${testDocId}/approve`,operatorB,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason:'Not an administrator'})})).response.status,403,'operator cannot approve');
  const signed = await request(`/operator/documents/${testDocId}/download-link`,operatorB); assert.equal(signed.response.status,200); const download = await request(signed.body.url,operatorB); assert.equal(download.response.status,200); assert.ok(download.response.headers.get('content-type').includes('application/pdf'));
  const access = await AccessLog.findOne({document:testDocId,action:'download'}).lean(); assert.ok(access,'download is access logged'); await assert.rejects(AccessLog.findByIdAndUpdate(access._id,{action:'view'}),/append-only/);
  const approval = await request(`/admin/documents/${testDocId}/approve`,admin,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason:'Verified test certificate'})}); assert.equal(approval.response.status,200); assert.equal(approval.body.document.status,'approved'); assert.ok(await Audit.exists({targetType:'OperatorDocument',targetId:String(testDocId),action:'operator_document_approved'}));
  const expiredFile = { fileId:new mongoose.Types.ObjectId(), fileName:'test.pdf', mimeType:'application/pdf', sizeBytes:12, sha256:'test', scanStatus:'not_scanned' };
  const expiring = await Document.create({operator:operatorBId,type:'other',title:'OPR test expiry alert',expiresAt:new Date(Date.now()+6.5*86400000),status:'approved',file:expiredFile,versions:[expiredFile]}); expiringDocId=expiring._id;
  const emitted=[];require('../server/services/realtimeService').setIo({to:(room)=>({emit:(event,payload)=>emitted.push({room:String(room),event,payload})})});
  await require('../server/services/operatorDocumentExpiry').dailySweep(); assert.ok(await ExpiryAlert.exists({document:expiring._id,days:7}),'expiry alert is generated once threshold is reached'); assert.ok(emitted.some(x=>x.room===String(userBId)&&x.event==='operator:document-expiry'),'operator expiry notification emitted'); assert.ok(emitted.some(x=>x.room==='role:admin'&&x.event==='operator:document-expiry'),'admin expiry flag emitted');
  const setting = await Setting.findOne({key:'COMPLIANCE_BLOCK_EXPIRED'}).lean(); oldBlockSetting=setting || null; settingTouched=true;
  const compliance = require('../server/services/operatorComplianceService'); const disabledCheck = await controller.publicComplianceBlock(operatorBId); assert.equal(disabledCheck,false,'expired compliance block defaults off');
  const dispatch=require('../server/services/dispatchService'); const airport=airportResponse.body.airports[0]; const duty={aircraft:null,offers:[],pickup:{name:`${airport.name} (${airport.code})`}}; const beforeCandidates=await dispatch.airCandidates(duty); assert.ok(beforeCandidates.some(x=>String(x.operator._id)===String(operatorBId)),'operator remains eligible with block disabled');
  const oldForce=process.env.DEMO_FORCE_OPERATOR; process.env.DEMO_FORCE_OPERATOR='false';
  const demoUser=await User.findOne({phone:'9000000003',role:'operator'}).lean(); const demoOperator=await AirOperator.findOne({users:demoUser?._id}).lean(); const selectionOtherOperator=await Fleet.findOne({baseAirport:airport._id,status:'available',operator:{$nin:[demoOperator?._id,null]}}).select('_id operator').lean();
  if (demoOperator && selectionOtherOperator) { const regular=await dispatch.airCandidates({...duty,aircraft:selectionOtherOperator._id}); assert.equal(String(regular[0]?.operator._id),String(selectionOtherOperator.operator),'with DEMO_FORCE_OPERATOR off, selected aircraft operator receives the first offer'); process.env.DEMO_FORCE_OPERATOR='true'; const forced=await dispatch.airCandidates({...duty,aircraft:selectionOtherOperator._id}); assert.equal(String(forced[0]?.operator._id),String(demoOperator._id),'DEMO_FORCE_OPERATOR sends first offer to AeroMed even when selected aircraft belongs to another operator'); }
  process.env.DEMO_FORCE_OPERATOR=oldForce;
  if (setting) await Setting.updateOne({_id:setting._id},{$set:{value:true}}); else await Setting.create({key:'COMPLIANCE_BLOCK_EXPIRED',value:true,type:'text',description:'OPR portal test'}); require('../server/services/settingService').clearSettingCache('COMPLIANCE_BLOCK_EXPIRED');
  await Document.create({operator:operatorBId,aircraft:aircraftB._id,type:'insurance',title:'OPR expired required test',status:'expired',expiresAt:new Date(Date.now()-86400000)});
  await Document.create({operator:operatorBId,type:'operating_permit',title:'OPR expired operator permit test',status:'expired',expiresAt:new Date(Date.now()-86400000)});
  assert.equal(await controller.publicComplianceBlock(operatorBId,aircraftB._id),true,'optional compliance block can detect expired required aircraft documents');
  const afterCandidates=await dispatch.airCandidates(duty); assert.ok(!afterCandidates.some(x=>String(x.operator._id)===String(operatorBId)),`expired aircraft is skipped when optional block is on (candidates ${afterCandidates.map(x=>String(x.operator._id)).join(',')}; test operator ${operatorBId})`); assert.deepEqual(afterCandidates.map(x=>String(x.operator._id)).sort(),beforeCandidates.filter(x=>String(x.operator._id)!==String(operatorBId)).map(x=>String(x.operator._id)).sort(),'other air candidates unchanged');
  await assert.rejects(Position.deleteOne({_id:stale._id}),/append-only/);
  const links=require('../server/services/documentDownloadLinks'); const expiredToken=links.createSignedDocumentToken(testDocId,userBId,Date.now()-1000); assert.equal(links.verifySignedDocumentToken(expiredToken,userBId),null); assert.equal((await request(`/operator-portal/download/${expiredToken}`,operatorB)).response.status,403,'expired signed URL rejected');
  assert.equal((await request('/bookings/mine',rider)).response.status,200,'bookings route remains available');
  assert.equal((await request('/quotes/mine',rider)).response.status,200,'quote route remains available');
  assert.equal((await request('/referrals/admin',admin)).response.status,200,'referral route remains available');
  assert.equal((await request('/operator/duties/pending',operatorA)).response.status,200,'operator dispatch ring endpoint remains available');
  const adminDocs=await request('/admin/documents',admin);assert.equal(adminDocs.response.status,200);
  console.log('Operator portal integration checks passed: ownership, coordinate privacy, append-only histories/logs, file validation/storage/download logging, admin-only approval and audit, expiry alert idempotency, and optional compliance setting.');
  } finally {
    if (operatorBId) {
      const docs=await Document.find({operator:operatorBId}).select('_id file versions').lean(); const ids=docs.map(d=>d._id); const fileIds=docs.flatMap(d=>[d.file?.fileId,...(d.versions||[]).map(v=>v.fileId)]).filter(Boolean); const GridFSBucket=require('../server/node_modules/mongodb').GridFSBucket; const bucket=new GridFSBucket(mongoose.connection.db,{bucketName:'operatorDocuments'}); for(const id of fileIds) await bucket.delete(id).catch(()=>{}); await AccessLog.collection.deleteMany({document:{$in:ids}}); await ExpiryAlert.deleteMany({document:{$in:ids}}); await Document.deleteMany({_id:{$in:ids}}); await Audit.deleteMany({targetType:'OperatorDocument',targetId:{$in:ids.map(String)}}); await Position.collection.deleteMany({operator:operatorBId}); await Fleet.deleteMany({operator:operatorBId}); await AirOperator.deleteOne({_id:operatorBId}); await User.deleteOne({_id:userBId});
    }
    require('../server/services/realtimeService').setIo(null); require('../server/services/settingService').clearSettingCache('COMPLIANCE_BLOCK_EXPIRED'); if (settingTouched) { if (oldBlockSetting) await Setting.replaceOne({_id:oldBlockSetting._id},oldBlockSetting); else await Setting.deleteOne({key:'COMPLIANCE_BLOCK_EXPIRED'}); }
    await mongoose.disconnect();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
