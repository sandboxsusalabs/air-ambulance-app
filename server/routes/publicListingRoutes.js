const express = require('express');
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/publicListingController');
const router = express.Router();
router.get('/coverage', controller.coverage);
router.get('/partners', controller.partners);
router.get('/admin', auth, requireRole('admin'), controller.adminList);
router.put('/admin/:type/:partnerRef', auth, requireRole('admin'), controller.save);
module.exports = router;
