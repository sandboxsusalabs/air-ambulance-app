const crypto = require('crypto');
const User = require('../models/User');

function signToken(user) {
  const secret = process.env.JWT_SECRET;
  if (!secret?.trim()) { const error = new Error('JWT_SECRET is not configured.'); error.status = 503; throw error; }
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({ sub: user._id.toString(), role: user.role, tokenVersion: user.tokenVersion || 0, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 30 * 86400 });
  const signature = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

async function auth(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ message: 'Authentication required.' });
    req.user = await userFromToken(token);
    if (!req.user) return res.status(401).json({ message: 'User account not found.' });
    next();
  } catch (error) { next(error); }
}

async function userFromToken(token) {
  const [header, payload, signature] = (token || '').split('.');
  if (!header || !payload || !signature || !process.env.JWT_SECRET?.trim()) return null;
  const expected = crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${header}.${payload}`).digest();
  const supplied = Buffer.from(signature, 'base64url');
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  if (!claims.exp || claims.exp <= Date.now() / 1000) return null;
  const user = await User.findById(claims.sub).select('-__v');
  if (!user || user.suspended || (user.tokenVersion || 0) !== (claims.tokenVersion || 0)) return null;
  return user;
}

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Authentication required.' });
  if (!roles.includes(req.user.role)) return res.status(403).json({ message: 'You do not have access to this resource.' });
  next();
};
module.exports = { auth, requireRole, signToken, userFromToken };
