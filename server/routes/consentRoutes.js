const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/consentController');
router.use(auth);
router.get('/mine', requireRole('rider'), controller.myRecords);
router.get('/bookings/:id', requireRole('rider'), controller.bookingRecord);
module.exports = router;
