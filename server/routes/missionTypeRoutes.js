const router = require('express').Router();
const { listMissionTypes } = require('../config/missionTypes');
router.get('/', async (_req, res, next) => { try { const types = await listMissionTypes(); res.json({ types: types.filter((item) => item.enabled).map(({ key, label, description, requiredFields, warnings, needsOpsReview }) => ({ key, label, description, questions: requiredFields || [], warnings: warnings || [], needsOpsReview: Boolean(needsOpsReview) })) }); } catch (error) { next(error); } });
module.exports = router;
