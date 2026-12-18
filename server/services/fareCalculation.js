const defaults = require('../config/fare');

const money = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

function calculateFare({ stage = 'estimate', aircraftPricePerKm = 0, distanceKm, flightHours = 0, operatorQuote, rule, addOns = [], gstRate = defaults.defaultGstRate, mandatoryCharges = defaults.mandatoryCharges, config = defaults }) {
  if (!Number.isFinite(Number(distanceKm)) || Number(distanceKm) < 0) throw new Error('distanceKm must be a non-negative number.');
  if (stage !== 'estimate' && stage !== 'confirmed') throw new Error('stage must be estimate or confirmed.');
  if (stage === 'confirmed' && (!Number.isFinite(Number(operatorQuote)) || Number(operatorQuote) < 0)) throw new Error('A valid operator quote is required for confirmed fares.');
  const distance = Number(distanceKm);
  const hours = Math.max(0, Number(flightHours) || 0);
  const estimateByKm = Number(aircraftPricePerKm || 0) * (distance + Math.max(Number(config.positioningMinimumKm) || 0, distance * (Number(config.positioningRate) || 0)));
  const minimumBilling = Math.max(0, Number(config.minimumBillingHours) - hours) * Math.max(0, Number(config.minimumBillingRatePerHour));
  const operatorCharge = money(stage === 'confirmed' ? Number(operatorQuote) : Math.max(estimateByKm, minimumBilling));
  const aeromedShare = money(rule?.aeromedFixedShare ?? config.defaultAeromedFixedShare);
  const normalizedAddOns = (addOns || []).map((item) => {
    const key = item.key || item.type;
    if (!Object.hasOwn(config.addOnDefaults, key)) throw new Error(`Unsupported add-on: ${key || 'unknown'}.`);
    const price = item.price == null ? config.addOnDefaults[key] : Number(item.price);
    if (!Number.isFinite(price) || price < 0) throw new Error(`Invalid price for add-on ${key}.`);
    return { key, label: item.label || (key === 'pickup_ground_ambulance' ? 'Pickup ground ambulance' : 'Destination ground ambulance'), price: money(price) };
  });
  const customerAirFare = money(operatorCharge + aeromedShare);
  const addOnTotal = money(normalizedAddOns.reduce((sum, item) => sum + item.price, 0));
  const mandatory = (mandatoryCharges || []).map((item) => ({ label: String(item.label || 'Mandatory charge'), amount: money(item.amount || 0) }));
  const mandatoryTotal = money(mandatory.reduce((sum, item) => sum + item.amount, 0));
  const rate = Number.isFinite(Number(gstRate)) && Number(gstRate) >= 0 ? Number(gstRate) : defaults.defaultGstRate;
  const gstAmount = money((customerAirFare + addOnTotal + mandatoryTotal) * rate);
  const taxes = { gstRate: rate, gstAmount, mandatoryCharges: mandatory, total: money(gstAmount + mandatoryTotal), financeNote: config.gstFinanceNote };
  return { operatorCharge, aeromedShare, customerAirFare, taxes, addOns: normalizedAddOns, customerTotal: money(customerAirFare + addOnTotal + taxes.total) };
}

module.exports = { calculateFare };
