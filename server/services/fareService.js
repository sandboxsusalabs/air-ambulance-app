const Aircraft = require('../models/Aircraft');
const PricingRule = require('../models/PricingRule');
const FareRecord = require('../models/FareRecord');
const defaults = require('../config/fare');
const { calculateFare } = require('./fareCalculation');
const { getSetting } = require('./settingService');

function ruleMatches(rule, input) {
  if (rule.aircraftCategory && rule.aircraftCategory !== input.aircraftCategory) return false;
  if (rule.distanceBand?.minKm != null && input.distanceKm < rule.distanceBand.minKm) return false;
  if (rule.distanceBand?.maxKm != null && input.distanceKm >= rule.distanceBand.maxKm) return false;
  if (rule.routeFrom && rule.routeFrom !== input.fromAirport) return false;
  if (rule.routeTo && rule.routeTo !== input.toAirport) return false;
  return true;
}

async function selectRule(input) {
  const rules = await PricingRule.find({ active: true }).sort({ version: -1 }).lean();
  return rules.find((rule) => rule.name !== 'Default' && ruleMatches(rule, input)) || rules.find((rule) => rule.name === 'Default') || {
    _id: null, version: 1, name: 'Built-in default', aeromedFixedShare: defaults.defaultAeromedFixedShare,
  };
}

async function createEstimate(body, createdBy = 'public') {
  const distanceKm = Number(body.distanceKm);
  const flightHours = Number(body.flightHours) || 0;
  if (!Number.isFinite(distanceKm) || distanceKm < 0) { const error = new Error('distanceKm must be a non-negative number.'); error.status = 400; throw error; }
  if (!body.aircraftId && !body.category) { const error = new Error('Provide aircraftId or category.'); error.status = 400; throw error; }
  let aircraft = null;
  if (body.aircraftId) aircraft = await Aircraft.findById(body.aircraftId).lean();
  if (body.aircraftId && !aircraft) { const error = new Error('Aircraft was not found.'); error.status = 404; throw error; }
  if (!aircraft && body.category) aircraft = await Aircraft.findOne({ $or: [{ type: body.category }, { name: body.category }] }).lean();
  if (!aircraft) { const error = new Error('Aircraft category was not found in the rate card.'); error.status = 404; throw error; }
  const aircraftCategory = body.category || aircraft?.type || 'standard';
  const input = { fromAirport: String(body.fromAirport || '').toUpperCase(), toAirport: String(body.toAirport || '').toUpperCase(), distanceKm, aircraftCategory };
  const rule = await selectRule(input);
  const currentGstRate = process.env.FARE_GST_RATE == null ? defaults.defaultGstRate : Number(process.env.FARE_GST_RATE);
  const gstPercent = await getSetting('fare.gstPercent', currentGstRate * 100);
  const calculation = calculateFare({ aircraftPricePerKm: aircraft?.pricePerKm || 0, distanceKm, flightHours, rule, addOns: body.addOns || [], gstRate: Number(gstPercent) / 100 });
  const record = await FareRecord.create({ inputs: { route: { fromAirport: input.fromAirport, toAirport: input.toAirport }, distanceKm, flightHours, aircraftCategory, aircraftId: aircraft?._id?.toString(), missionType: body.missionType || 'medical transport' }, ruleId: rule._id, ruleVersion: rule.version, ...calculation, status: 'estimate' });
  return { record, view: { airFare: { label: 'Consolidated air fare', amount: calculation.customerAirFare }, addOns: calculation.addOns, taxes: calculation.taxes, total: calculation.customerTotal, timestamp: record.createdAt, status: 'estimate', assumptions: ['Indicative estimate based on aircraft rate card and selected assumptions.', 'GST rate to be confirmed by finance.'] } };
}

function assertNewVersion(body) {
  const share = Number(body.aeromedFixedShare);
  if (!body.name?.trim() || !Number.isFinite(share) || share < 0) { const error = new Error('name and a non-negative aeromedFixedShare are required.'); error.status = 400; throw error; }
}

const nextRuleVersion = (previousVersion = 0) => Number(previousVersion || 0) + 1;
function validateOverrideInput({ newTotal, reason, approverName }) {
  return Number.isFinite(Number(newTotal)) && Number(newTotal) >= 0 && Boolean(String(reason || '').trim()) && Boolean(String(approverName || '').trim());
}

async function createRuleVersion(body, createdBy) {
  assertNewVersion(body);
  const previous = await PricingRule.findOne({ name: body.name.trim() }).sort({ version: -1 });
  if (previous) await PricingRule.updateOne({ _id: previous._id, active: true }, { $set: { active: false } });
  return PricingRule.create({ ...body, name: body.name.trim(), version: nextRuleVersion(previous?.version), active: true, createdBy });
}

async function overrideFare(id, { newTotal, reason, approverName }, actor) {
  if (!validateOverrideInput({ newTotal, reason, approverName })) { const error = new Error('newTotal, reason, and approverName are required.'); error.status = 400; throw error; }
  const fare = await FareRecord.findById(id);
  if (!fare) { const error = new Error('Fare record was not found.'); error.status = 404; throw error; }
  const oldValue = fare.customerTotal;
  fare.overrides.push({ at: new Date(), by: actor, reason: reason.trim(), approver: approverName.trim(), oldValue, newValue: Number(newTotal) });
  fare.revisions.push({ at: new Date(), by: actor, reason: reason.trim(), oldTotal: oldValue, newTotal: Number(newTotal) });
  fare.customerTotal = Number(newTotal);
  await fare.save();
  return fare;
}

module.exports = { createEstimate, createRuleVersion, overrideFare, nextRuleVersion, validateOverrideInput };
