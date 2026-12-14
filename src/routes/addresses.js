const express = require('express');

const controller = require('../controllers/addresses');

const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, requireRole('CUSTOMER'));

// GET /api/addresses
router.get('/', controller.getRoot);

// POST /api/addresses
router.post('/', controller.postRoot);

// PUT /api/addresses/:id
router.put('/:id', controller.putById);

// DELETE /api/addresses/:id
router.delete('/:id', controller.deleteById);

module.exports = router;
