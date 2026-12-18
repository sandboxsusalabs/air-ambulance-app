const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/hospitalPortalController');

router.use(auth, requireRole('hospital'));
router.get('/dashboard', controller.dashboard);
router.get('/profile', controller.getProfile);
router.put('/profile', controller.updateProfile);
router.get('/capacity', controller.listCapacity);
router.post('/capacity', controller.updateCapacity);
router.get('/alerts', controller.alerts);
module.exports = router;
