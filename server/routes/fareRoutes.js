const express = require('express');
const { auth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/fareController');
const publicRouter = express.Router();
const adminRouter = express.Router();

publicRouter.post('/estimate', controller.estimate);
adminRouter.get('/admin/fare/:id', auth, requireRole('admin'), controller.getFare);
adminRouter.post('/admin/fare/:id/override', auth, requireRole('admin'), controller.override);
adminRouter.get('/admin/pricing-rules', auth, requireRole('admin'), controller.listRules);
adminRouter.post('/admin/pricing-rules', auth, requireRole('admin'), controller.createRule);
adminRouter.patch('/admin/pricing-rules/:id', auth, requireRole('admin'), controller.deactivateRule);
module.exports = { publicRouter, adminRouter, register(app) { app.use('/api/fare', publicRouter); app.use('/api', adminRouter); } };
