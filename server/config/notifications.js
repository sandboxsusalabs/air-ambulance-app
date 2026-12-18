const parsedRetentionDays = Number.parseInt(process.env.NOTIFY_RETENTION_DAYS || '90', 10)
module.exports = {
  retentionDays: Number.isInteger(parsedRetentionDays) ? Math.max(1, Math.min(3650, parsedRetentionDays)) : 90,
  cleanupIntervalMs: 24 * 60 * 60 * 1000,
  listLimit: 100,
  perMinuteLimit: 120,
}
