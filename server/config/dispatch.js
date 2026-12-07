module.exports = Object.freeze({
  offerTimeoutMs: Object.freeze({ ground: 30_000, air: 60_000 }),
  candidateRadiusKm: 25,
  expandedRadiusKm: 50,
  maxAttempts: 8,
  sweepIntervalMs: 2_000,
  dispatchLockMs: 15_000,
});
