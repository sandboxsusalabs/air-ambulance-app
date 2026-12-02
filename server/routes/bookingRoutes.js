const express = require('express');
const { createBooking, getBooking, listBookings } = require('../controllers/bookingController');

const router = express.Router();
router.post('/', createBooking);
router.get('/', listBookings);
router.get('/:id', getBooking);
module.exports = router;
