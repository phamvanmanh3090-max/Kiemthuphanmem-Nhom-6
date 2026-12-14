const express = require('express');

const controller = require('../controllers/catalog');

const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

// GET /api/categories (Public)
router.get('/categories', controller.getCategories);

// GET /api/products (Public - list, search, filter, sort, pagination)
router.get('/products', controller.getProducts);

// GET /api/products/:id (Public - detail + variants + images + reviews)
router.get('/products/:id', controller.getProductsById);

// POST /api/products/:id/reviews (Customer - FR-22)
router.post('/products/:id/reviews', authenticate, requireRole('CUSTOMER'), controller.postProductsByIdReviews);

module.exports = router;
