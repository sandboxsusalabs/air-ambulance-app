const router = require('express').Router();
const { requestOtp, verifyOtp } = require('../controllers/authController');
const { auth } = require('../middleware/auth');
router.post('/request-otp', requestOtp);
router.post('/verify-otp', verifyOtp);
router.get('/me', auth, (req, res) => res.json({ user: req.user }));
module.exports = router;
