const router = require('express').Router();
const controller = require('../controllers/hospitalPortalController');
router.get('/:id/capacity', controller.publicCapacity);
module.exports = router;
