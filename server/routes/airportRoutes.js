const express = require('express');
const { listAirports, nearestAirport } = require('../controllers/airportController');
const { airportFleet } = require('../controllers/fleetController');

const router = express.Router();
router.get('/nearest', nearestAirport);
router.get('/:id/fleet', airportFleet);
router.get('/', listAirports);
module.exports = router;
