const leadMinutes = Number.parseInt(process.env.DISPATCH_LEAD_MINUTES || '60', 10);
module.exports = Object.freeze({
  dispatchLeadMinutes: Number.isFinite(leadMinutes) && leadMinutes >= 0 ? leadMinutes : 60,
  scheduleSweepIntervalMs: 30_000,
  scheduleLockMs: 60_000,
  demoScheduleToolsEnabled: process.env.DEMO_BOTS === 'true' || process.env.DEMO_SCHEDULE_TOOLS === 'true',
});
