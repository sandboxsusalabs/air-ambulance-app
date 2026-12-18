const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/consentController');
router.use(auth, requireRole('admin'));
router.post('/', controller.createNoticeVersion);
module.exports = router;
