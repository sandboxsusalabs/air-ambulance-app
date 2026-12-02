const express = require('express');
const { listAircraft } = require('../controllers/aircraftController');

const router = express.Router();
router.get('/', listAircraft);
module.exports = router;
