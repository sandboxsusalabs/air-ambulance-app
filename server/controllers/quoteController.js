const mongoose = require('mongoose');
const Quote = require('../models/Quote');
const quoteService = require('../services/quoteService');

exports.operatorSettings = async (_req, res, next) => { try { res.json(await quoteService.quoteSettings()); } catch (error) { next(error); } };

exports.createRequest = async (req, res, next) => {
  try { res.status(201).json({ quotes: await quoteService.createQuoteRequests(req.body || {}, req.user) }); } catch (error) { next(error); }
};
exports.listMine = async (req, res, next) => {
  try { res.json({ quotes: await quoteService.riderQuotes(req.user._id) }); } catch (error) { next(error); }
};
exports.riderSummary = async (req, res, next) => {
  try { res.json(await quoteService.riderQuoteSummary(req.user._id)); } catch (error) { next(error); }
};
exports.operatorSummary = async (req, res, next) => {
  try { res.json(await quoteService.operatorQuoteSummary(req.user._id)); } catch (error) { next(error); }
};
exports.markSeen = async (req, res, next) => {
  try { res.json(await quoteService.markQuoteSeen(req.params.id, req.user)); } catch (error) { next(error); }
};
exports.getMine = async (req, res, next) => {
  try { const quote = await quoteService.quoteForRider(req.params.id, req.user._id); res.json(quoteService.customerView(quote)); } catch (error) { next(error); }
};
exports.accept = async (req, res, next) => {
  try { res.json(await quoteService.acceptQuote(req.params.id, req.user)); } catch (error) { next(error); }
};
exports.decline = async (req, res, next) => {
  try { res.json(await quoteService.declineByRider(req.params.id, req.user, req.body?.reason)); } catch (error) { next(error); }
};
exports.question = async (req, res, next) => {
  try { res.json(await quoteService.askQuestion(req.params.id, req.user, req.body?.note)); } catch (error) { next(error); }
};
exports.operatorList = async (req, res, next) => {
  try { res.json({ quotes: await quoteService.operatorRequests(req.user._id) }); } catch (error) { next(error); }
};
exports.operatorGet = async (req, res, next) => {
  try { const quote = await quoteService.quoteForOperator(req.params.id, req.user._id); res.json(quoteService.operatorView(quote)); } catch (error) { next(error); }
};
exports.send = async (req, res, next) => {
  try { res.json(await quoteService.sendQuote(req.params.id, req.user, req.body || {})); } catch (error) { next(error); }
};
exports.revise = async (req, res, next) => {
  try { res.json(await quoteService.sendQuote(req.params.id, req.user, req.body || {}, true)); } catch (error) { next(error); }
};
exports.operatorDecline = async (req, res, next) => {
  try { res.json(await quoteService.declineByOperator(req.params.id, req.user, req.body?.reason)); } catch (error) { next(error); }
};
exports.adminList = async (_req, res, next) => {
  try { res.json({ quotes: await quoteService.adminQuotes() }); } catch (error) { next(error); }
};
exports.sweep = async (_req, res) => res.json({ expired: await quoteService.sweepExpiredQuotes() });
exports.notFound = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid quote id.' });
  const exists = await Quote.exists({ _id: req.params.id });
  return res.status(exists ? 403 : 404).json({ message: 'Quote is not available to this account.' });
};
