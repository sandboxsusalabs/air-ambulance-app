const HospitalCapacity = require('../models/HospitalCapacity');
const { defaultValidityHours } = require('../config/hospitalCapacity');
const { getSetting } = require('./settingService');

function capacityFreshness(capacity, now = new Date()) {
  if (!capacity) return 'unknown';
  const validUntil = new Date(capacity.validUntil);
  return Number.isFinite(validUntil.getTime()) && validUntil > now ? 'fresh' : 'stale';
}

function publicCapacityView(capacity, now = new Date()) {
  const freshness = capacityFreshness(capacity, now);
  if (!capacity) return { status: 'unknown', generalBeds: null, icuBeds: null, ventilatorBeds: null, lastUpdatedAt: null };
  const visible = freshness === 'fresh';
  return {
    status: visible ? 'fresh' : 'unknown',
    generalBeds: visible ? capacity.generalBeds : null,
    icuBeds: visible ? capacity.icuBeds : null,
    ventilatorBeds: visible ? capacity.ventilatorBeds : null,
    lastUpdatedAt: capacity.updatedAt || null,
  };
}

async function createCapacity(hospital, user, data, now = new Date()) {
  const validityHours = await getSetting('hospitalCapacity.validityHours', defaultValidityHours);
  const validityMs = Math.max(1, Number(validityHours) || defaultValidityHours) * 60 * 60 * 1000;
  return HospitalCapacity.create({
    hospital, updatedBy: user, updatedAt: now,
    validUntil: new Date(now.getTime() + validityMs),
    generalBeds: data.generalBeds, icuBeds: data.icuBeds, ventilatorBeds: data.ventilatorBeds,
    specialties: data.specialties || {}, notes: data.notes || '',
  });
}

module.exports = { capacityFreshness, publicCapacityView, createCapacity };
