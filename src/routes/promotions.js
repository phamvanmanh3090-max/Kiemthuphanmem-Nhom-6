const express = require('express');

const controller = require('../controllers/promotions');

const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

// POST /api/promotions/validate (Customer)
router.post('/validate', authenticate, requireRole('CUSTOMER'), controller.postValidate);

module.exports = router;
