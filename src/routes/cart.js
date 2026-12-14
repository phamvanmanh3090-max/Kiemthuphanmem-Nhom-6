const express = require('express');

const controller = require('../controllers/cart');

const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

// All cart endpoints require authenticated CUSTOMER
router.use(authenticate, requireRole('CUSTOMER'));

// GET /api/cart
router.get('/', controller.getRoot);

// POST /api/cart/items
router.post('/items', controller.postItems);

// PATCH /api/cart/items/:id
router.patch('/items/:id', controller.patchItemsById);

// DELETE /api/cart/items/:id
router.delete('/items/:id', controller.deleteItemsById);

module.exports = router;
