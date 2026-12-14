const express = require('express');

const controller = require('../controllers/auth');

const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

// POST /api/auth/register (Public)
router.post('/register', controller.postRegister);

// POST /api/auth/login (Public)
router.post('/login', controller.postLogin);

// POST /api/auth/logout (Customer/Admin)
router.post('/logout', authenticate, controller.postLogout);

// GET /api/auth/me (Customer/Admin)
router.get('/me', authenticate, controller.getMe);

module.exports = router;
