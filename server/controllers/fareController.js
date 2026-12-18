const PricingRule = require('../models/PricingRule');
const FareRecord = require('../models/FareRecord');
const { createEstimate, createRuleVersion, overrideFare } = require('../services/fareService');
const { customerFareView } = require('../utils/fareViews');

const actorName = (req) => req.user?.name || req.user?.phone || 'admin';
exports.estimate = async (req, res, next) => {
  try { const { record, view } = await createEstimate(req.body); res.status(201).json(customerFareView({ customerAirFare: view.airFare.amount, addOns: view.addOns, taxes: view.taxes, customerTotal: view.total, timestamp: record.createdAt, status: record.status, assumptions: view.assumptions })); } catch (error) { next(error); }
};
exports.getFare = async (req, res, next) => {
  try { const fare = await FareRecord.findById(req.params.id).populate('ruleId').lean(); if (!fare) return res.status(404).json({ message: 'Fare record was not found.' }); res.json({ ...fare, margin: fare.customerTotal - fare.operatorCharge - fare.aeromedShare - fare.addOns.reduce((sum, item) => sum + item.price, 0) - fare.taxes.total }); } catch (error) { next(error); }
};
exports.listRules = async (_req, res, next) => { try { res.json(await PricingRule.find().sort({ name: 1, version: -1 }).lean()); } catch (error) { next(error); } };
exports.createRule = async (req, res, next) => { try { res.status(201).json(await createRuleVersion(req.body, actorName(req))); } catch (error) { next(error); } };
exports.deactivateRule = async (req, res, next) => { try { const rule = await PricingRule.findByIdAndUpdate(req.params.id, { $set: { active: false } }, { new: true }); if (!rule) return res.status(404).json({ message: 'Pricing rule was not found.' }); res.json(rule); } catch (error) { next(error); } };
exports.override = async (req, res, next) => { try { res.json(await overrideFare(req.params.id, req.body, actorName(req))); } catch (error) { next(error); } };
