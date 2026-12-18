const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/pickupEtaController');
router.get('/:bookingId', auth, requireRole('admin'), controller.adminEstimate);
module.exports = router;
