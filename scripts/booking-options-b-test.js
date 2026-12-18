const assert = require('node:assert/strict');
const { estimatePickupEta, customerView, selectNearestFreshDriver } = require('../server/services/pickupEtaEstimate');
const { defaults } = require('../server/config/pickupEta');
const pricing = require('../shared/journeyPricing.json');

const computedAt = '2026-12-16T10:00:00.000Z';
const base = {
  config: defaults, computedAt, groundAccessMinutes: 10, patientToAirportMinutes: 20, handoverMinutes: 15,
  departureAirport: { _id: 'airport-internal-id', name: 'Delhi Airport', code: 'DEL', lat: 28.5, lng: 77.1 },
  aircraft: { _id: 'aircraft-internal-id', tailNumber: 'VT-TEST', status: 'available' },
};

function main() {
  const pricingBefore = JSON.stringify(pricing);

  const available = estimatePickupEta({ ...base, aircraftPositioningMinutes: 0 });
  assert.equal(available.components.dispatchPreparation.value, 15);
  assert.equal(available.components.aircraftPositioning.value, 0);
  assert.equal(available.components.groundAccess.value, 10);
  assert.equal(available.totals.earliestPickup.value, 25);
  assert.equal(available.totals.earliestWheelsUp.value, 70);

  const returning = estimatePickupEta({ ...base, aircraftPositioningMinutes: 100 });
  assert.equal(returning.components.aircraftPositioning.value, 100);
  assert.equal(returning.totals.earliestWheelsUp.value, 125);

  const noDriver = estimatePickupEta({ ...base, groundAccessMinutes: 'unknown', aircraftPositioningMinutes: 0 });
  assert.equal(noDriver.components.groundAccess.value, 'unknown');
  assert.equal(noDriver.totals.earliestPickup.value, 'unknown');
  assert.match(noDriver.components.groundAccess.message, /An ambulance will be arranged by our team/);

  const operatorEstimate = estimatePickupEta({ ...base, aircraftPositioningMinutes: 42, aircraftPositioningSource: 'operator estimate' });
  assert.equal(operatorEstimate.components.aircraftPositioning.value, 42);
  assert.equal(operatorEstimate.components.aircraftPositioning.source, 'operator estimate');

  const now = new Date(computedAt);
  const stale = { _id: 'stale-driver', city: 'Delhi', isOnline: true, isAvailable: true, location: { lat: 28.6, lng: 77.2, updatedAt: '2026-12-16T09:50:00.000Z' } };
  const fresh = { _id: 'fresh-driver', city: 'Delhi', isOnline: true, isAvailable: true, location: { lat: 28.7, lng: 77.3, updatedAt: '2026-12-16T09:58:00.000Z' } };
  const nearest = selectNearestFreshDriver([stale, fresh], { lat: 28.5, lng: 77.1 }, { now, staleMinutes: 5, roadFactor: 1.3, speedKmph: 35, city: 'Delhi' });
  assert.equal(nearest.driver._id, 'fresh-driver', 'stale driver fixes must be ignored');
  assert.equal(selectNearestFreshDriver([], { lat: 28.5, lng: 77.1 }, { now, staleMinutes: 5 }), null, 'no online driver candidate must remain unknown');

  const publicResponse = customerView({ ...available, internal: { driver: { _id: 'user-secret', name: 'Private Driver', phone: '9876543210', location: { lat: 28.61, lng: 77.22 } }, aircraftId: 'internal-aircraft-id' } });
  const publicJson = JSON.stringify(publicResponse);
  for (const secret of ['Private Driver', '9876543210', 'user-secret', 'internal-aircraft-id', '28.61', '77.22']) assert.equal(publicJson.includes(secret), false, `public estimate leaked ${secret}`);
  assert.deepEqual(JSON.parse(JSON.stringify(pricing)), JSON.parse(pricingBefore), 'estimate must not mutate journey pricing inputs');
  assert.equal(available.disclaimer, 'Estimate only. Not a guaranteed arrival or departure time.');
  console.log('Pickup ETA estimate unit checks passed.');
}

main();
