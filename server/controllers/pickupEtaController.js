const service = require('../services/pickupEtaService');
exports.publicEstimate = async (req, res, next) => { try { res.json(await service.estimatePublic(req.body || {})); } catch (error) { next(error); } };
exports.adminEstimate = async (req, res, next) => { try { res.json(await service.estimateAdmin(req.params.bookingId)); } catch (error) { next(error); } };
