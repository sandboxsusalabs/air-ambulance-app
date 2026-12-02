const express = require('express');
const { listHospitals, searchHospitals, getHospital } = require('../controllers/hospitalController');

const router = express.Router();
router.get('/search', searchHospitals);
router.get('/', listHospitals);
router.get('/:id', getHospital);
module.exports = router;
