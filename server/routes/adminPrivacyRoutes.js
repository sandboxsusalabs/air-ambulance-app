const router = require('express').Router(); const { auth, requireRole } = require('../middleware/auth'); const c = require('../controllers/privacyController');
router.use(auth, requireRole('admin'));
router.get('/inventory', c.inventory); router.get('/retention', c.retention); router.get('/retention/runs', c.runs); router.post('/retention/dry-run', c.dryRun); router.post('/retention/apply', c.applyRetention); router.put('/retention/policies/:dataClass', c.updatePolicy); router.post('/holds', c.hold); router.patch('/holds/:id/release', c.releaseHold); router.get('/requests/assignees', c.assignees); router.get('/requests', c.adminRequests); router.get('/requests/:id/records', c.requestRecords); router.patch('/requests/:id/:action', c.privacyAction);
module.exports = router;
