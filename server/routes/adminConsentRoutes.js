const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/consentController');
router.use(auth, requireRole('admin'));
router.get('/', controller.adminList);
router.post('/:id/review', controller.markReviewed);
router.get('/verify-chain', controller.verifyChain);
module.exports = router;
