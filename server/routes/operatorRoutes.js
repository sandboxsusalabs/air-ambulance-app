const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/dispatchController');
router.use(auth, requireRole('operator'));
router.get('/duties/pending', controller.pendingOperatorDuties);
router.get('/dashboard', controller.operatorDashboard);
router.post('/duties/:id/accept', controller.acceptOperatorDuty);
module.exports = router;
