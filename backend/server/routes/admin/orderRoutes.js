/**
 * ==============================================================
 * ADMIN ORDER ROUTES - Định tuyến quản lý đơn hàng (Admin)
 * ==============================================================
 * Base path: /api/admin/orders
 * 
 * Các endpoint:
 * 1. GET / - Lấy danh sách tất cả đơn hàng
 * 2. PUT /:id - Cập nhật trạng thái đơn hàng
 * 
 * TẤT CẢ routes yêu cầu quyền Admin (adminMiddleware)
 */
const express = require('express');
const router = express.Router();

const adminMiddleware = require('../../middleware/adminMiddleware');
const adminOrderController = require('../../controllers/admin/orderController');

// Bảo vệ toàn bộ route bằng adminMiddleware
router.use(adminMiddleware);

// GET /api/admin/orders - Lấy danh sách tất cả đơn hàng
router.get('/', adminOrderController.getOrders);

// PUT /api/admin/orders/:id - Cập nhật trạng thái đơn hàng
router.put('/:id', adminOrderController.updateOrderStatus);

module.exports = router;


