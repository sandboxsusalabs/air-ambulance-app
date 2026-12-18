const router = require('express').Router(); const { auth, requireRole } = require('../middleware/auth'); const c = require('../controllers/privacyController');
router.use(auth, requireRole('rider'));
router.get('/export', c.exportOwn); router.get('/requests', c.myRequests); router.post('/requests', c.createRequest);
module.exports = router;
