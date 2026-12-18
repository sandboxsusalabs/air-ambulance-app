const User = require('../models/User');
const { signToken } = require('../middleware/auth');
const AirOperator = require('../models/AirOperator');
const Airport = require('../models/Airport');
const Fleet = require('../models/Fleet');
const mongoose = require('mongoose');
const HospitalAccount = require('../models/HospitalAccount');
const roles = ['rider', 'driver', 'operator', 'admin', 'hospital'];
const cleanPhone = (value) => typeof value === 'string' ? value.replace(/[\s()-]/g, '') : '';

exports.requestOtp = async (req, res) => {
  const phone = cleanPhone(req.body?.phone);
  const role = req.body?.role;
  if (!/^\+?\d{7,15}$/.test(phone) || !roles.includes(role)) return res.status(400).json({ message: 'Provide a valid phone and role.' });
  const user = await User.findOne({ phone }).select('_id role').lean();
  const needsOperatorSetup = role === 'operator' && (!user || !await AirOperator.exists({ users: user._id }));
  res.json({ message: 'Demo OTP sent.', demoOtp: '123456', isNewAccount: !user, needsOperatorSetup });
};

exports.verifyOtp = async (req, res) => {
  const phone = cleanPhone(req.body?.phone);
  const { otp, name, role, companyName, baseAirportId } = req.body || {};
  if (!/^\+?\d{7,15}$/.test(phone) || otp !== '123456' || !roles.includes(role)) return res.status(400).json({ message: 'Invalid phone, OTP, or role.' });
  const signupAirport = role === 'operator' && (!await User.exists({ phone }) || !await AirOperator.exists({ users: (await User.findOne({ phone }).select('_id').lean())?._id }));
  let airport;
  if (signupAirport) {
    if (typeof companyName !== 'string' || !companyName.trim() || companyName.trim().length > 120 || !mongoose.isValidObjectId(baseAirportId)) return res.status(400).json({ message: 'Company name and a valid base airport are required for operator signup.' });
    airport = await Airport.findById(baseAirportId).select('_id city').lean();
    if (!airport) return res.status(400).json({ message: 'Select a valid base airport.' });
    if (await AirOperator.exists({ companyName: companyName.trim() })) return res.status(409).json({ message: 'That company name is already in use. Choose another name.' });
  }
  let user = await User.findOne({ phone });
  if (user?.suspended) return res.status(403).json({ message: 'This account is suspended. Please contact your administrator.' });
  if (user && user.role !== role) return res.status(409).json({ message: `This phone is registered as ${user.role}.` });
  if (role === 'hospital' && !user) return res.status(403).json({ message: 'No hospital account found for this number. Please ask your administrator to create one.' });
  if (role === 'hospital' && !await HospitalAccount.exists({ user: user._id, active: true })) return res.status(403).json({ message: 'No active hospital account is linked to this number. Please ask your administrator for help.' });
  const createdUser = !user;
  if (!user) user = await User.create({ phone, role, name: typeof name === 'string' ? name.trim().slice(0, 120) : '' });
  else if (typeof name === 'string' && name.trim() && !user.name) { user.name = name.trim().slice(0, 120); await user.save(); }
  if (signupAirport) {
    let operator;
    try {
      const normalizedCompany = companyName.trim();
      operator = await AirOperator.create({ companyName: normalizedCompany, city: airport.city, contactPhone: phone, baseAirports: [airport._id], users: [user._id] });
      const pilots = [
        { name: 'Captain A. Sharma', licenseNo: `START-${user.id.slice(-6)}-P1`, status: 'available' },
        { name: 'Captain R. Nair', licenseNo: `START-${user.id.slice(-6)}-P2`, status: 'available' },
      ];
      const starterFleet = [1, 2].map((index) => ({
        tailNumber: `START-${user.id.slice(-6)}-${index}`,
        aircraftType: 'Starter Air Ambulance', model: 'Beechcraft King Air C90', baseAirport: airport._id, status: 'available',
        capacity: 2, cruiseSpeed: 450, pricePerKm: 280, equipment: ['Portable oxygen', 'Basic cardiac monitor', 'Suction unit'],
        staff: { doctors: 0, paramedics: 1, nurses: 1 }, facilities: ['Stretcher', 'Medical oxygen'], operator: operator._id, pilots,
      }));
      await Fleet.create(starterFleet);
    } catch (error) {
      if (operator) { await Fleet.deleteMany({ operator: operator._id }); await AirOperator.deleteOne({ _id: operator._id }); }
      if (createdUser) await User.deleteOne({ _id: user._id });
      if (error.code === 11000) return res.status(409).json({ message: 'Company name or starter aircraft registration already exists. Choose another company name.' });
      throw error;
    }
  }
  user.lastLoginAt = new Date(); await user.save();
  res.json({ token: signToken(user), user });
};
