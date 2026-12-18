const router = require('express').Router();
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/quoteController');

router.use(auth);
router.post('/requests', requireRole('rider'), controller.createRequest);
router.get('/mine', requireRole('rider'), controller.listMine);
router.get('/summary', requireRole('rider'), controller.riderSummary);
router.post('/:id/seen', requireRole('rider', 'operator'), controller.markSeen);
router.get('/admin', requireRole('admin'), controller.adminList);
router.get('/operator/settings', requireRole('operator'), controller.operatorSettings);
router.get('/operator/requests', requireRole('operator'), controller.operatorList);
router.get('/operator/requests/:id', requireRole('operator'), controller.operatorGet);
router.post('/operator/requests/:id/quote', requireRole('operator'), controller.send);
router.post('/operator/requests/:id/revise', requireRole('operator'), controller.revise);
router.post('/operator/requests/:id/decline', requireRole('operator'), controller.operatorDecline);
router.get('/:id', requireRole('rider'), controller.getMine);
router.post('/:id/accept', requireRole('rider'), controller.accept);
router.post('/:id/decline', requireRole('rider'), controller.decline);
router.post('/:id/question', requireRole('rider'), controller.question);

module.exports = router;
