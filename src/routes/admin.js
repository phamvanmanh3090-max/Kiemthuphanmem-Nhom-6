const express = require('express');

const controller = require('../controllers/admin');

const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

// All admin endpoints strictly require ADMIN role (BR-14, FR-20)
router.use(authenticate, requireRole('ADMIN'));

// GET /api/admin/dashboard (FR-23)
router.get('/dashboard', controller.getDashboard);

// ================= CATEGORIES (FR-15) =================
router.get('/categories', controller.getCategories);

router.post('/categories', controller.postCategories);

router.put('/categories/:id', controller.putCategoriesById);

router.delete('/categories/:id', controller.deleteCategoriesById);

// ================= PRODUCTS (FR-16) =================
router.get('/products', controller.getProducts);

router.post('/products', controller.postProducts);

router.put('/products/:id', controller.putProductsById);

router.delete('/products/:id', controller.deleteProductsById);

// ================= VARIANTS & STOCK (FR-17) =================
router.get('/variants', controller.getVariants);

router.post('/variants', controller.postVariants);

router.put('/variants/:id/stock', controller.putVariantsByIdStock);

// ================= ORDERS (FR-18) =================
router.get('/orders', controller.getOrders);

router.patch('/orders/:id/status', controller.patchOrdersByIdStatus);

// PATCH /api/admin/orders/:id/payment (BR-10: mark COD as PAID)
router.patch('/orders/:id/payment', controller.patchOrdersByIdPayment);

// ================= CUSTOMERS (FR-19) =================
router.get('/customers', controller.getCustomers);

// ================= PROMOTIONS (FR-21) =================
router.get('/promotions', controller.getPromotions);

router.post('/promotions', controller.postPromotions);

router.put('/promotions/:id', controller.putPromotionsById);

module.exports = router;
