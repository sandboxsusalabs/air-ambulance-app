const express = require('express');
const { overview, getFleetAircraft } = require('../controllers/fleetController');

const router = express.Router();
router.get('/overview', overview);
router.get('/:id', getFleetAircraft);
module.exports = router;
