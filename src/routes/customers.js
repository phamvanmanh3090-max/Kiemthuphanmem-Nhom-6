const express = require('express');

const controller = require('../controllers/customers');

const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, requireRole('CUSTOMER'));

// GET /api/customers/profile
router.get('/profile', controller.getProfile);

// PUT /api/customers/profile
router.put('/profile', controller.putProfile);

// PUT /api/customers/change-password
router.put('/change-password', controller.putChangePassword);

module.exports = router;
