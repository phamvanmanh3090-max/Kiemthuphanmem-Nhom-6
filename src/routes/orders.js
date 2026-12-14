const express = require('express');

const controller = require('../controllers/orders');

const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

// POST /api/orders (Customer)
router.post('/', authenticate, requireRole('CUSTOMER'), controller.postRoot);

// GET /api/orders/my (Customer)
router.get('/my', authenticate, requireRole('CUSTOMER'), controller.getMy);

// GET /api/orders/:id (Customer/Admin)
router.get('/:id', authenticate, requireRole('CUSTOMER', 'ADMIN'), controller.getById);

// PATCH /api/orders/:id/cancel (Customer)
router.patch('/:id/cancel', authenticate, requireRole('CUSTOMER'), controller.patchByIdCancel);

module.exports = router;
