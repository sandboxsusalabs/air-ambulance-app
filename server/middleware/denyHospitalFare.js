const { userFromToken } = require('./auth');

module.exports = async function denyHospitalFare(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return next();
    const user = await userFromToken(token);
    if (user?.role === 'hospital') return res.status(403).json({ message: 'Hospital accounts cannot access fare data.' });
    return next();
  } catch (error) { return next(error); }
};
