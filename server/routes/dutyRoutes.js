const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/dispatchController');
router.post('/:id/accept', auth, requireRole('driver'), controller.acceptDriverDuty);
router.post('/:id/decline', auth, requireRole('driver', 'operator'), controller.declineDuty);
router.post('/:id/status', auth, requireRole('driver', 'operator', 'admin'), controller.updateDutyStatus);
module.exports = router;
