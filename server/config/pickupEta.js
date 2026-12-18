const { getSetting } = require('../services/settingService');

const defaults = {
  DISPATCH_PREP_MINUTES: 15,
  GROUND_AVG_SPEED_KMPH: 35,
  ROAD_FACTOR: 1.3,
  RAMP_BUFFER_MINUTES: 10,
  STALE_DRIVER_FIX_MINUTES: 5,
  uncertaintyMinutes: { dispatchPreparation: 2, aircraftPositioning: 5, groundAccess: 6, patientToAirport: 5, rampBuffer: 2 },
};
async function getPickupEtaConfig() {
  const configured = await getSetting('booking.pickupEta', defaults);
  const value = configured && typeof configured === 'object' ? configured : defaults;
  const positive = (key, minimum = 0) => Number.isFinite(Number(value[key])) && Number(value[key]) >= minimum ? Number(value[key]) : defaults[key];
  const bands = { ...defaults.uncertaintyMinutes };
  for (const key of Object.keys(bands)) if (Number.isFinite(Number(value.uncertaintyMinutes?.[key])) && Number(value.uncertaintyMinutes[key]) >= 0) bands[key] = Number(value.uncertaintyMinutes[key]);
  return {
    DISPATCH_PREP_MINUTES: positive('DISPATCH_PREP_MINUTES'),
    GROUND_AVG_SPEED_KMPH: positive('GROUND_AVG_SPEED_KMPH', 1),
    ROAD_FACTOR: positive('ROAD_FACTOR', 1),
    RAMP_BUFFER_MINUTES: positive('RAMP_BUFFER_MINUTES'),
    STALE_DRIVER_FIX_MINUTES: positive('STALE_DRIVER_FIX_MINUTES'),
    uncertaintyMinutes: bands,
  };
}
module.exports = { defaults, getPickupEtaConfig };
