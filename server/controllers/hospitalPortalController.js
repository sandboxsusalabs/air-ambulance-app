const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const HospitalAccount = require('../models/HospitalAccount');
const HospitalProfile = require('../models/HospitalProfile');
const HospitalCapacity = require('../models/HospitalCapacity');
const User = require('../models/User');
const HospitalPortalAudit = require('../models/HospitalPortalAudit');
const { publicCapacityView, capacityFreshness, createCapacity } = require('../services/hospitalPortalService');

async function accountFor(req, res) {
  const account = await HospitalAccount.findOne({ user: req.user._id, active: true }).populate('hospital', 'name city state address').lean();
  if (!account) { res.status(403).json({ message: 'No active hospital account is linked to this user.' }); return null; }
  return account;
}

exports.publicCapacity = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid hospital id.' });
    const hospital = await Hospital.findById(req.params.id).select('_id').lean();
    if (!hospital) return res.status(404).json({ message: 'Hospital not found.' });
    const latest = await HospitalCapacity.findOne({ hospital: hospital._id }).sort({ updatedAt: -1 }).lean();
    return res.json(publicCapacityView(latest));
  } catch (error) { return next(error); }
};

exports.dashboard = async (req, res, next) => {
  try {
    const account = await accountFor(req, res); if (!account) return;
    const [profile, capacity] = await Promise.all([
      HospitalProfile.findOne({ hospital: account.hospital._id }).lean(),
      HospitalCapacity.findOne({ hospital: account.hospital._id }).sort({ updatedAt: -1 }).lean(),
    ]);
    const privateCapacity = capacity ? { ...publicCapacityView(capacity), status: capacityFreshness(capacity) } : publicCapacityView(null);
    return res.json({ hospital: account.hospital, roleInOrg: account.roleInOrg, profile: profile || null, capacity: privateCapacity, referrals: 0 });
  } catch (error) { return next(error); }
};

exports.getProfile = async (req, res, next) => {
  try {
    const account = await accountFor(req, res); if (!account) return;
    return res.json({ profile: await HospitalProfile.findOne({ hospital: account.hospital._id }).lean() || null, hospital: account.hospital });
  } catch (error) { return next(error); }
};

exports.updateProfile = async (req, res, next) => {
  try {
    const account = await accountFor(req, res); if (!account) return;
    const allowed = ['legalName', 'registrationNumber', 'address', 'contactPersons', 'specialties', 'servicesOffered', 'receivingCapabilities'];
    const fields = Object.fromEntries(allowed.filter((key) => req.body?.[key] !== undefined).map((key) => [key, req.body[key]]));
    const profile = await HospitalProfile.findOneAndUpdate(
      { hospital: account.hospital._id }, { $set: fields, $setOnInsert: { hospital: account.hospital._id } },
      { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    return res.json({ profile });
  } catch (error) { return next(error); }
};

exports.listCapacity = async (req, res, next) => {
  try {
    const account = await accountFor(req, res); if (!account) return;
    const history = await HospitalCapacity.find({ hospital: account.hospital._id }).sort({ updatedAt: -1 }).limit(20).lean();
    return res.json({ capacity: publicCapacityView(history[0]), history });
  } catch (error) { return next(error); }
};

exports.updateCapacity = async (req, res, next) => {
  try {
    const account = await accountFor(req, res); if (!account) return;
    const body = req.body || {};
    const counts = ['generalBeds', 'icuBeds', 'ventilatorBeds'];
    if (counts.some((key) => !Number.isInteger(body[key]) || body[key] < 0)) return res.status(400).json({ message: 'Bed counts must be non-negative whole numbers.' });
    if (body.notes !== undefined && (typeof body.notes !== 'string' || body.notes.length > 1000)) return res.status(400).json({ message: 'Notes must be 1000 characters or fewer.' });
    if (body.specialties !== undefined && (!body.specialties || typeof body.specialties !== 'object' || Array.isArray(body.specialties) || Object.values(body.specialties).some((value) => typeof value !== 'boolean'))) return res.status(400).json({ message: 'Specialty availability must contain yes/no values.' });
    const capacity = await createCapacity(account.hospital._id, req.user._id, body);
    return res.status(201).json({ capacity });
  } catch (error) { return next(error); }
};

exports.alerts = async (req, res, next) => {
  try { if (!await accountFor(req, res)) return; return res.json({ alerts: [] }); }
  catch (error) { return next(error); }
};

exports.adminList = async (_req, res, next) => {
  try {
    const accounts = await HospitalAccount.find().populate('user', 'name phone role').populate('hospital', 'name city state').lean();
    const ids = accounts.map((item) => item.hospital?._id).filter(Boolean);
    const profiles = await HospitalProfile.find({ hospital: { $in: ids } }).lean();
    const byHospital = new Map(profiles.map((profile) => [String(profile.hospital), profile]));
    return res.json({ hospitals: accounts.map((account) => ({ ...account, profile: byHospital.get(String(account.hospital?._id)) || null })) });
  } catch (error) { return next(error); }
};

exports.adminDirectory = async (_req, res, next) => {
  try {
    const hospitals = await Hospital.find().select('_id name city state address').sort({ city: 1, name: 1 }).lean();
    return res.json({ hospitals });
  } catch (error) { return next(error); }
};

exports.createAccount = async (req, res, next) => {
  try {
    const { phone, staffName, hospitalId, roleInOrg } = req.body || {};
    const normalizedPhone = typeof phone === 'string' ? phone.replace(/[\s()-]/g, '') : '';
    if (!/^\+?\d{7,15}$/.test(normalizedPhone)) return res.status(400).json({ message: 'Provide a valid phone number.' });
    if (typeof staffName !== 'string' || !staffName.trim() || staffName.trim().length > 120) return res.status(400).json({ message: 'Staff name is required (up to 120 characters).' });
    if (!mongoose.isValidObjectId(hospitalId)) return res.status(400).json({ message: 'Choose a hospital from the directory.' });
    if (!['admin', 'staff'].includes(roleInOrg)) return res.status(400).json({ message: 'Choose an organisation role.' });
    const hospital = await Hospital.findById(hospitalId).select('_id').lean();
    if (!hospital) return res.status(404).json({ message: 'Hospital was not found in the directory.' });
    if (await User.exists({ phone: normalizedPhone })) return res.status(409).json({ message: 'This phone number already belongs to an account.' });
    const user = await User.create({ phone: normalizedPhone, name: staffName.trim(), role: 'hospital' });
    try {
      const account = await HospitalAccount.create({ user: user._id, hospital: hospital._id, roleInOrg, active: true });
      await Promise.all([
        HospitalProfile.updateOne({ hospital: hospital._id }, { $setOnInsert: { hospital: hospital._id } }, { upsert: true, setDefaultsOnInsert: true }),
        HospitalCapacity.create({ hospital: hospital._id, generalBeds: 0, icuBeds: 0, ventilatorBeds: 0, updatedBy: user._id, updatedAt: new Date(0), validUntil: new Date(0), notes: 'Awaiting first capacity update.' }),
      ]);
      await HospitalPortalAudit.create({ actor: req.user._id, action: 'account_created', user: user._id, hospital: hospital._id, details: { phone: normalizedPhone, roleInOrg } });
      return res.status(201).json({ account: { ...account.toObject(), user: { _id: user._id, phone: user.phone, name: user.name, role: user.role } } });
    } catch (error) {
      await HospitalAccount.deleteOne({ user: user._id, hospital: hospital._id });
      await User.deleteOne({ _id: user._id });
      throw error;
    }
  } catch (error) { return next(error); }
};

exports.setAccountActive = async (req, res, next) => {
  try {
    const { id } = req.params; const { active } = req.body || {};
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid account id.' });
    if (typeof active !== 'boolean') return res.status(400).json({ message: 'Active status must be true or false.' });
    const account = await HospitalAccount.findById(id);
    if (!account) return res.status(404).json({ message: 'Hospital account not found.' });
    account.active = active; await account.save();
    await HospitalPortalAudit.create({ actor: req.user._id, action: active ? 'account_reactivated' : 'account_suspended', user: account.user, hospital: account.hospital });
    return res.json({ account });
  } catch (error) { return next(error); }
};

exports.setVerification = async (req, res, next) => {
  try {
    const { id } = req.params; const { status } = req.body || {};
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid hospital id.' });
    if (!['verified', 'suspended'].includes(status)) return res.status(400).json({ message: 'Status must be verified or suspended.' });
    const hospital = await Hospital.findById(id).select('_id').lean();
    if (!hospital) return res.status(404).json({ message: 'Hospital not found.' });
    const update = { verificationStatus: status };
    if (status === 'verified') { update.verifiedBy = req.user._id; update.verifiedAt = new Date(); }
    else { update.verifiedBy = null; update.verifiedAt = null; }
    const profile = await HospitalProfile.findOneAndUpdate({ hospital: hospital._id }, { $set: update, $setOnInsert: { hospital: hospital._id } }, { returnDocument: 'after', upsert: true, runValidators: true });
    if (status === 'verified') await HospitalPortalAudit.create({ actor: req.user._id, action: 'profile_verified', hospital: hospital._id, details: { profile: profile._id } });
    return res.json({ profile });
  } catch (error) { return next(error); }
};

exports._accountForTest = accountFor;
