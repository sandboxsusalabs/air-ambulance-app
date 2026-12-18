const crypto = require('crypto');
const PublicListing = require('../models/PublicListing');
const PartnerOnboarding = require('../models/PartnerOnboarding');
const AirOperator = require('../models/AirOperator');
const Hospital = require('../models/Hospital');
const Airport = require('../models/Airport');
const Fleet = require('../models/Fleet');
const { getSetting } = require('./settingService');
const { logAdminAction } = require('./adminAuditService');

let cache = { expiresAt: 0, coverage: null, partners: null };
const invalidate = () => { cache = { expiresAt: 0, coverage: null, partners: null }; };
const permissionItem = (onboarding) => onboarding?.checklist?.find((item) => item.key === 'written_permission' && item.done && String(item.evidenceReference || '').trim());
async function eligibility(type, partner) {
  const onboarding = await PartnerOnboarding.findOne({ type, [type]: partner }).select('status checklist').lean();
  return { onboarding, permission: permissionItem(onboarding) };
}
function slug() { return crypto.randomBytes(8).toString('hex'); }
async function publicData() {
  const ttl = Math.max(1, Math.min(600, Number(await getSetting('public.cacheTtlSeconds', 600)) || 600));
  if (cache.expiresAt > Date.now()) return { coverage: cache.coverage, partners: cache.partners, maxAge: Math.min(60, ttl) };
  const listings = await PublicListing.find({ listed: true }).lean();
  const valid = [];
  for (const row of listings) {
    const { onboarding, permission } = await eligibility(row.type, row.partner);
    if (onboarding?.status === 'verified' && permission) valid.push(row);
  }
  const hospitals = valid.filter((row) => row.type === 'hospital');
  const operators = valid.filter((row) => row.type === 'operator');
  const [hospitalDocs, allHospitals, verifiedOperatorRecords] = await Promise.all([
    Hospital.find({ _id: { $in: hospitals.map((x) => x.partner) } }).select('city state').lean(),
    Hospital.find({}).select('city state').lean(),
    PartnerOnboarding.find({ type: 'operator', status: 'verified', operator: { $ne: null } }).select('operator').lean(),
  ]);
  const activeOperatorIds = verifiedOperatorRecords.map((x) => x.operator).filter(Boolean);
  const operatorDocs = activeOperatorIds.length ? await AirOperator.find({ _id: { $in: activeOperatorIds } }).select('baseAirports').lean() : [];
  const hospitalMap = new Map(hospitalDocs.map((x) => [String(x._id), x]));
  const operatorMap = new Map(operatorDocs.map((x) => [String(x._id), x]));
  const cityState = new Map(allHospitals.map((x) => [x.city, x.state]));
  const partnerRows = valid.flatMap((row) => {
    const org = (row.type === 'hospital' ? hospitalMap : operatorMap).get(String(row.partner));
    if (!org) return [];
    return [{ slug: row.slug, displayName: row.displayName, type: row.type, city: org.city || '', state: row.type === 'hospital' ? org.state || '' : cityState.get(org.city) || '', shortDescription: row.shortDescription, publicCapabilities: row.publicCapabilities }];
  });
  const baseIds = [...new Set(operatorDocs.flatMap((operator) => operator.baseAirports || []).map(String))];
  const activeBases = baseIds.length ? await Fleet.distinct('baseAirport', { operator: { $in: operatorDocs.map((x) => x._id) }, baseAirport: { $in: baseIds } }) : [];
  const airportRows = activeBases.length ? await Airport.find({ _id: { $in: activeBases } }).select('code name city').sort({ city: 1 }).lean() : [];
  const coverage = { airports: airportRows.map((x) => ({ code: x.code, name: x.name, city: x.city, state: cityState.get(x.city) || '' })), hospitalCities: [...new Map(hospitalDocs.map((x) => [x.city, { city: x.city, state: x.state }])).values()], generatedAt: new Date().toISOString() };
  cache = { expiresAt: Date.now() + ttl * 1000, coverage, partners: partnerRows };
  return { coverage, partners: partnerRows, maxAge: Math.min(60, ttl) };
}
async function hideIneligible(type, partner, actor = null) {
  const row = await PublicListing.findOne({ type, partner, listed: true });
  if (!row) return false;
  const { onboarding, permission } = await eligibility(type, partner);
  if (onboarding?.status === 'verified' && permission) return false;
  const before = { listed: row.listed, displayName: row.displayName };
  const why = `Automatically hidden: partner status ${onboarding?.status || 'missing'} or listing permission unavailable.`;
  row.history.push({ listed: false, displayName: row.displayName, shortDescription: row.shortDescription, publicCapabilities: row.publicCapabilities, listingPermissionRef: row.listingPermissionRef, reason: why, changedBy: actor, at: new Date() });
  row.listed = false; await row.save(); invalidate();
  if (actor) await logAdminAction({ actor, action: 'public_listing.auto_hide', targetType: 'public_listing', targetId: row._id, reason: why, before, after: { listed: false }, ip: '' });
  return true;
}
module.exports = { invalidate, slug, eligibility, publicData, hideIneligible, permissionItem };
