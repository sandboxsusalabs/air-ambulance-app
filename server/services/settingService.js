const Setting = require('../models/Setting');
const cache = new Map();
async function getSetting(key, fallback) {
  const cached = cache.get(key); if (cached && cached.expiresAt > Date.now()) return cached.value;
  try { const row = await Setting.findOne({ key }).select('value').lean(); if (!row) return fallback; cache.set(key, { value: row.value, expiresAt: Date.now() + 5000 }); return row.value; }
  catch { return fallback; }
}
function clearSettingCache(key) { if (key) cache.delete(key); else cache.clear(); }
module.exports = { getSetting, clearSettingCache };
