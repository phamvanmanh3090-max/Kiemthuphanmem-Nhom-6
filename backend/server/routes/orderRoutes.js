/**
 * ==============================================================
 * ORDER ROUTES - Định tuyến đơn hàng
 * ==============================================================
 * Base path: /api/orders
 * 
 * Các endpoint:
 * 1. POST /check-coupon - Kiểm tra mã giảm giá (public, không cần login)
 * 2. POST / - Tạo đơn hàng mới (cần login)
 * 
 * Chú ý:
 * - checkCoupon: Public API để user kiểm tra mã trước khi checkout
 * - createOrder: Private API, cần authMiddleware
 */
const express = require('express');
const router = express.Router();
const orderController = require('../controllers/orderController');
const authMiddleware = require('../middleware/authMiddleware');

// Route kiểm tra mã giảm giá (không cần auth)
// User có thể kiểm tra trước khi đăng nhập
router.post('/check-coupon', orderController.checkCoupon);

// Route tạo đơn hàng (cần auth)
// Bắt buộc phải đăng nhập mới đặt hàng được
router.post('/', authMiddleware, orderController.createOrder);

module.exports = router;