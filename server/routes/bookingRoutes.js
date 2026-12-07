const express = require('express');
const { createBooking, getBooking, listBookings, listMyBookings, getTrackingBooking, submitRating } = require('../controllers/bookingController');

const router = express.Router();
const { auth, requireRole } = require('../middleware/auth');
const dispatchController = require('../controllers/dispatchController');
router.post('/', auth, requireRole('rider'), createBooking);
router.get('/mine', auth, requireRole('rider'), listMyBookings);
router.get('/:id/tracking', auth, requireRole('rider'), getTrackingBooking);
router.post('/:id/rating', auth, requireRole('rider'), submitRating);
router.post('/duties/:id/retry', auth, requireRole('rider'), dispatchController.retryDuty);
router.post('/:id/cancel', auth, requireRole('rider', 'admin'), dispatchController.cancelBooking);
router.post('/:id/dispatch-leg-3', auth, requireRole('admin'), dispatchController.manualDispatchLeg3);
router.get('/', listBookings);
router.get('/:id', getBooking);
module.exports = router;
