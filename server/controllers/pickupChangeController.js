const service = require('../services/pickupChangeService');
exports.preview = async (req, res, next) => { try { res.json(await service.preview(req.params.id, req.user, req.body || {})); } catch (error) { next(error); } };
exports.current = async (req, res, next) => { try { res.json(await service.currentPickup(req.params.id, req.user)); } catch (error) { next(error); } };
exports.create = async (req, res, next) => { try { res.status(201).json(await service.create(req.params.id, req.user, req.body || {}, req.ip)); } catch (error) { next(error); } };
exports.pending = async (_req, res, next) => { try { res.json({ changes: await service.pending() }); } catch (error) { next(error); } };
exports.review = async (req, res, next) => { try { res.json({ change: await service.review(req.params.changeId, req.user, req.body?.action, req.body?.reason, req.ip) }); } catch (error) { next(error); } };
