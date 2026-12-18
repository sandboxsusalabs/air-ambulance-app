const DISCLAIMER = 'Estimate only. Not a guaranteed arrival or departure time.';
const round = (number) => Math.round(number * 10) / 10;
const { haversineKm } = require('../utils/geo');

function component(value, uncertainty, source, computedAt, message) {
  if (value === 'unknown' || !Number.isFinite(Number(value))) return { value: 'unknown', range: null, source, computedAt, ...(message ? { message } : {}) };
  const minutes = Math.max(0, Number(value));
  const band = Math.max(0, Number(uncertainty) || 0);
  return { value: round(minutes), range: { min: round(Math.max(0, minutes - band)), max: round(minutes + band) }, source, computedAt };
}

function estimatePickupEta(input = {}) {
  const config = input.config || {};
  const bands = config.uncertaintyMinutes || {};
  const computedAt = input.computedAt instanceof Date ? input.computedAt.toISOString() : input.computedAt || null;
  const dispatchPreparation = component(config.DISPATCH_PREP_MINUTES ?? 15, bands.dispatchPreparation, 'estimate', computedAt);
  const aircraftPositioning = component(input.aircraftPositioningMinutes ?? 'unknown', bands.aircraftPositioning, input.aircraftPositioningSource || 'estimate', computedAt, input.aircraftPositioningMessage);
  const groundAccess = component(input.groundAccessMinutes ?? 'unknown', bands.groundAccess, input.groundAccessSource || 'last known driver position', computedAt, input.groundAccessMessage || 'An ambulance will be arranged by our team');
  const patientToAirport = component(input.patientToAirportMinutes ?? 'unknown', bands.patientToAirport, 'estimate', computedAt, 'Travel time to the departure airport is not available');
  const rampBuffer = component(config.RAMP_BUFFER_MINUTES ?? 10, bands.rampBuffer, 'estimate', computedAt);
  const handoverMinutes = Math.max(0, Number(input.handoverMinutes) || 0);
  const earliestPickup = groundAccess.value === 'unknown'
    ? component('unknown', 0, 'estimate', computedAt, 'An ambulance will be arranged by our team')
    : component(Number(dispatchPreparation.value) + Number(groundAccess.value), Number(dispatchPreparation.range.max - dispatchPreparation.value) + Number(groundAccess.range.max - groundAccess.value), 'estimate', computedAt);

  let earliestWheelsUp = component('unknown', 0, 'estimate', computedAt, 'Arrival time cannot be estimated until an ambulance and aircraft are ready');
  if (earliestPickup.value !== 'unknown' && patientToAirport.value !== 'unknown' && aircraftPositioning.value !== 'unknown') {
    const calculate = (pickup, patient, aircraft, ramp, prep) => Math.max(pickup + patient + handoverMinutes, prep + aircraft) + ramp;
    const value = calculate(earliestPickup.value, patientToAirport.value, aircraftPositioning.value, rampBuffer.value, dispatchPreparation.value);
    const min = calculate(earliestPickup.range.min, patientToAirport.range.min, aircraftPositioning.range.min, rampBuffer.range.min, dispatchPreparation.range.min);
    const max = calculate(earliestPickup.range.max, patientToAirport.range.max, aircraftPositioning.range.max, rampBuffer.range.max, dispatchPreparation.range.max);
    earliestWheelsUp = { value: round(value), range: { min: round(min), max: round(max) }, source: 'estimate', computedAt };
  }
  const assumptions = [
    `Dispatch preparation is ${dispatchPreparation.value} minutes.`,
    `Ground access uses ${config.GROUND_AVG_SPEED_KMPH ?? 35} km/h and a ${config.ROAD_FACTOR ?? 1.3} road factor when no route is available.`,
    `Aircraft ramp buffer is ${rampBuffer.value} minutes.`,
    `Patient handover is assumed to take ${round(handoverMinutes)} minutes.`,
  ];
  if (groundAccess.value === 'unknown') assumptions.push('No fresh online and available ground ambulance fix was found.');
  if (aircraftPositioning.value === 'unknown') assumptions.push('Aircraft positioning time is not available.');
  return {
    departureAirport: input.departureAirport ? { name: input.departureAirport.name || '', code: input.departureAirport.code || '' } : null,
    aircraft: input.aircraft ? { label: input.aircraft.tailNumber || input.aircraft.model || 'Selected aircraft' } : null,
    components: { dispatchPreparation, aircraftPositioning, groundAccess, patientToAirport, rampBuffer },
    totals: { earliestPickup, earliestWheelsUp },
    assumptions,
    disclaimer: DISCLAIMER,
    computedAt,
  };
}

function customerView(result) {
  return {
    departureAirport: result.departureAirport,
    aircraft: result.aircraft,
    components: result.components,
    totals: result.totals,
    assumptions: result.assumptions,
    disclaimer: DISCLAIMER,
    computedAt: result.computedAt,
  };
}

function selectNearestFreshDriver(drivers = [], pickup, { now = new Date(), staleMinutes = 5, roadFactor = 1.3, speedKmph = 35, city = '', candidateRadiusKm = 25, expandedRadiusKm = 50 } = {}) {
  const cutoff = new Date(new Date(now).getTime() - Number(staleMinutes) * 60000);
  const eligible = drivers.filter((driver) => driver?.isOnline === true && driver?.isAvailable === true && !driver.currentDutyId
    && Number.isFinite(Number(driver.location?.lat)) && Number.isFinite(Number(driver.location?.lng))
    && Number.isFinite(new Date(driver.location?.updatedAt).getTime()) && new Date(driver.location.updatedAt) >= cutoff)
    .map((driver) => {
      const straightLineKm = haversineKm(Number(driver.location.lat), Number(driver.location.lng), Number(pickup.lat), Number(pickup.lng));
      const roadKm = straightLineKm * Number(roadFactor);
      return { driver, straightLineKm, roadKm, minutes: roadKm / Number(speedKmph) * 60 };
    });
  let candidates = eligible.filter((item) => (city && item.driver.city?.toLowerCase() === city.toLowerCase()) || item.straightLineKm <= candidateRadiusKm);
  if (!candidates.length) candidates = eligible.filter((item) => item.straightLineKm <= expandedRadiusKm);
  return candidates.sort((a, b) => a.minutes - b.minutes)[0] || null;
}

module.exports = { DISCLAIMER, estimatePickupEta, customerView, selectNearestFreshDriver };
