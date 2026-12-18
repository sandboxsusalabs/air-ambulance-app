const { getSetting } = require('../services/settingService');

const missionTypes = [
  { key: 'hospital_to_hospital', label: 'Hospital to hospital', description: 'Transfer a patient between care facilities.', enabled: true, requiredFields: [{ key: 'referringHospital', label: 'Referring hospital name', type: 'text', maxLength: 160 }, { key: 'referringDoctor', label: 'Referring doctor name', type: 'text', maxLength: 120 }, { key: 'referringDoctorPhone', label: 'Referring doctor phone', type: 'phone', maxLength: 20 }, { key: 'receivingHospitalInformed', label: 'Receiving hospital informed?', type: 'yesno' }], warnings: [], needsOpsReview: false },
  { key: 'home_to_hospital', label: 'Home to hospital', description: 'Arrange transport from a home or residence.', enabled: true, requiredFields: [{ key: 'accessNotes', label: 'Access notes (floor, lift, landmark)', type: 'text', maxLength: 500 }], warnings: [], needsOpsReview: false },
  { key: 'scene_to_hospital', label: 'Scene to hospital', description: 'Request pickup from an incident scene.', enabled: true, requiredFields: [{ key: 'accessNotes', label: 'Scene or landing-site access note', type: 'text', maxLength: 500 }], warnings: ['Aircraft may not be able to land at the scene. The operator will confirm the landing site and ground transfer.'], needsOpsReview: false },
  { key: 'remote_evacuation', label: 'Remote evacuation', description: 'Request evacuation from a remote location.', enabled: false, requiredFields: [], warnings: ['Enable when partner capability is validated'], needsOpsReview: false },
  { key: 'other', label: 'Other', description: 'Describe a different mission requirement.', enabled: true, requiredFields: [{ key: 'details', label: 'Mission details', type: 'text', maxLength: 500 }], warnings: [], needsOpsReview: true },
];

async function listMissionTypes() { return getSetting('missionTypes', missionTypes); }
async function validateMission(type, details, { allowMissing = false } = {}) {
  const types = await listMissionTypes();
  if (!type && allowMissing) return { missionType: undefined, missionDetails: {} };
  if (typeof type !== 'string') throw Object.assign(new Error('Choose a mission type.'), { status: 400 });
  const config = types.find((item) => item.key === type);
  if (!config || !config.enabled) throw Object.assign(new Error('This mission type is unknown or unavailable.'), { status: 400 });
  const input = details && typeof details === 'object' && !Array.isArray(details) ? details : {};
  const clean = {};
  for (const field of config.requiredFields || []) {
    const value = input[field.key];
    if (field.type === 'yesno') {
      if (value !== 'yes' && value !== 'no' && value !== true && value !== false) throw Object.assign(new Error(`${field.label} is required.`), { status: 400 });
      clean[field.key] = value === 'yes' || value === true ? 'yes' : 'no';
    } else if (typeof value !== 'string' || !value.trim() || value.trim().length > field.maxLength) throw Object.assign(new Error(`${field.label} is required (maximum ${field.maxLength} characters).`), { status: 400 });
    else if (field.type === 'phone' && !/^\+?[0-9][0-9 ()-]{6,18}$/.test(value.trim())) throw Object.assign(new Error(`${field.label} must be a valid phone number.`), { status: 400 });
    else clean[field.key] = value.trim();
  }
  return { missionType: type, missionDetails: clean, needsOpsReview: Boolean(config.needsOpsReview) };
}
module.exports = { missionTypes, listMissionTypes, validateMission };
