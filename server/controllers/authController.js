const User = require('../models/User');
const { signToken } = require('../middleware/auth');
const roles = ['rider', 'driver', 'operator', 'admin'];
const cleanPhone = (value) => typeof value === 'string' ? value.replace(/[\s()-]/g, '') : '';

exports.requestOtp = async (req, res) => {
  const phone = cleanPhone(req.body?.phone);
  const role = req.body?.role;
  if (!/^\+?\d{7,15}$/.test(phone) || !roles.includes(role)) return res.status(400).json({ message: 'Provide a valid phone and role.' });
  res.json({ message: 'Demo OTP sent.', demoOtp: '123456' });
};

exports.verifyOtp = async (req, res) => {
  const phone = cleanPhone(req.body?.phone);
  const { otp, name, role } = req.body || {};
  if (!/^\+?\d{7,15}$/.test(phone) || otp !== '123456' || !roles.includes(role)) return res.status(400).json({ message: 'Invalid phone, OTP, or role.' });
  let user = await User.findOne({ phone });
  if (user && user.role !== role) return res.status(409).json({ message: `This phone is registered as ${user.role}.` });
  if (!user) user = await User.create({ phone, role, name: typeof name === 'string' ? name.trim().slice(0, 120) : '' });
  else if (typeof name === 'string' && name.trim() && !user.name) { user.name = name.trim().slice(0, 120); await user.save(); }
  res.json({ token: signToken(user), user });
};
