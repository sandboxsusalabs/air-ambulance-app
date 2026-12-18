const mongoose = require('mongoose');
const PublicListing = require('../models/PublicListing');
const AirOperator = require('../models/AirOperator');
const Hospital = require('../models/Hospital');
const Airport = require('../models/Airport');
const Fleet = require('../models/Fleet');
const HospitalProfile = require('../models/HospitalProfile');
const PartnerOnboarding = require('../models/PartnerOnboarding');
const { logAdminAction } = require('../services/adminAuditService');
const { invalidate, slug, ensureCanList, eligibility, publicData } = require('../services/publicListingService');
const reason = (value) => typeof value === 'string' && value.trim().length >= 3 && value.trim().length <= 500 ? value.trim() : '';
const ip = (req) => req.ip || req.socket?.remoteAddress || '';

exports.coverage = async (req, res, next) => { try { const data = await publicData(); res.set('Cache-Control', `public, max-age=${data.maxAge}, stale-while-revalidate=60`); res.json(data.coverage); } catch (e) { next(e); } };
exports.partners = async (req, res, next) => { try { const data = await publicData(); res.set('Cache-Control', `public, max-age=${data.maxAge}, stale-while-revalidate=60`); res.json({ partners: data.partners }); } catch (e) { next(e); } };
exports.adminList = async (req, res, next) => { try {
  const filter = { status: 'verified', type: { $in: ['operator', 'hospital'] } }; if (['operator', 'hospital'].includes(req.query.type)) filter.type = req.query.type;
  const rows = await PartnerOnboarding.find(filter).select('type operator hospital checklist status').populate('operator', 'companyName city baseAirports').populate('hospital', 'name city state').lean();
  const listings = await PublicListing.find({}).lean(); const byPartner = new Map(listings.map((x) => [`${x.type}:${x.partner}`, x]));
  res.json({ partners: rows.map((row) => { const type = row.type; const org = row[type]; const listing = byPartner.get(`${type}:${org?._id}`) || null; return { type, partnerRef: String(org?._id || ''), partnerName: type === 'operator' ? org?.companyName : org?.name, city: org?.city || '', state: org?.state || '', status: row.status, permissionDone: Boolean(row.checklist?.some((item) => item.key === 'written_permission' && item.done && item.evidenceReference)), listing: listing ? { slug: listing.slug, listed: listing.listed, displayName: listing.displayName, shortDescription: listing.shortDescription, publicCapabilities: listing.publicCapabilities, listingPermissionRef: listing.listingPermissionRef } : null }; }) });
} catch (e) { next(e); } };
exports.save = async (req, res, next) => { try {
  const { type, partnerRef } = req.params; const input = req.body || {};
  if (!['operator', 'hospital'].includes(type) || !mongoose.isValidObjectId(partnerRef)) return res.status(400).json({ message: 'Choose a valid partner.' });
  const displayName = typeof input.displayName === 'string' ? input.displayName.trim() : ''; const shortDescription = typeof input.shortDescription === 'string' ? input.shortDescription.trim() : '';
  const capabilities = input.publicCapabilities;
  if (!displayName || displayName.length > 120 || shortDescription.length > 200 || !Array.isArray(capabilities) || capabilities.length > 30 || capabilities.some((x) => typeof x !== 'string' || !x.trim() || x.trim().length > 80) || typeof input.listed !== 'boolean') return res.status(400).json({ message: 'Provide a display name, description up to 200 characters, valid capabilities, and listed status.' });
  const why = reason(input.reason); if (!why) return res.status(400).json({ message: 'A reason of at least 3 characters is required.' });
  const Org = type === 'operator' ? AirOperator : Hospital; const org = await Org.findById(partnerRef).lean(); if (!org) return res.status(404).json({ message: 'Partner not found.' });
  if (type === 'operator') {
    const [categories, airports] = await Promise.all([Fleet.distinct('aircraftType', { operator: org._id }), Airport.find({ _id: { $in: org.baseAirports || [] } }).select('city').lean()]);
    const allowed = new Set([...categories, ...airports.map((x) => x.city)].map((x) => String(x).toLowerCase()));
    if (capabilities.some((item) => !allowed.has(item.trim().toLowerCase()))) return res.status(400).json({ message: 'Operator capabilities may contain only aircraft categories and base cities.' });
  } else {
    const profile = await HospitalProfile.findOne({ hospital: org._id }).select('specialties servicesOffered receivingCapabilities').lean();
    const profileServices = Object.entries(profile?.receivingCapabilities || {}).filter(([, enabled]) => enabled).map(([key]) => key);
    const allowed = new Set([...(org.specialties || []), ...(profile?.specialties || []), ...(profile?.servicesOffered || []), ...profileServices].map((x) => String(x).toLowerCase()));
    if (capabilities.some((item) => !allowed.has(item.trim().toLowerCase()))) return res.status(400).json({ message: 'Hospital capabilities may contain only recorded services.' });
  }
  const { onboarding, permission } = await eligibility(type, partnerRef);
  if (input.listed && (onboarding?.status !== 'verified' || !permission)) return res.status(409).json({ message: 'Partner must be verified and have written listing permission recorded.' });
  const beforeRow = await PublicListing.findOne({ type, partner: partnerRef }); const before = beforeRow ? { listed: beforeRow.listed, displayName: beforeRow.displayName, shortDescription: beforeRow.shortDescription, publicCapabilities: beforeRow.publicCapabilities } : null;
  const listing = beforeRow || new PublicListing({ type, partner: partnerRef, slug: slug(), listed: false, displayName });
  const next = { listed: input.listed, displayName, shortDescription, publicCapabilities: capabilities.map((x) => x.trim()), listingPermissionRef: permission?.evidenceReference || '' };
  listing.history.push({ ...next, reason: why, changedBy: req.user._id, at: new Date() }); Object.assign(listing, next);
  if (input.listed) { listing.listedBy = req.user._id; listing.listedAt = new Date(); }
  await listing.save(); invalidate();
  await logAdminAction({ actor: req.user, action: input.listed ? 'public_listing.show' : 'public_listing.hide', targetType: 'public_listing', targetId: listing._id, reason: why, before, after: next, ip: ip(req) });
  res.json({ listing: { slug: listing.slug, listed: listing.listed, displayName: listing.displayName, shortDescription: listing.shortDescription, publicCapabilities: listing.publicCapabilities } });
} catch (e) { next(e); } };
