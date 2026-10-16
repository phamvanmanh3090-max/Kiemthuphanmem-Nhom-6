/**
 * ==============================================================
 * ADMIN COUPON ROUTES - Định tuyến quản lý mã giảm giá (Admin)
 * ==============================================================
 * Base path: /api/admin/coupons
 * 
 * Các endpoint CRUD:
 * 1. GET / - Lấy danh sách mã giảm giá
 * 2. POST / - Tạo mã giảm giá mới
 * 3. PUT /:id - Cập nhật mã giảm giá
 * 4. DELETE /:id - Xóa mã giảm giá
 * 
 * TẤT CẢ routes yêu cầu: authMiddleware + adminMiddleware
 */
const express = require('express');
const router = express.Router();
const couponController = require('../../controllers/admin/couponController');
const adminMiddleware = require('../../middleware/adminMiddleware');
const authMiddleware = require('../../middleware/authMiddleware');

// Tất cả routes đều yêu cầu xác thực và quyền Admin
router.use(authMiddleware);
router.use(adminMiddleware);

// GET - Lấy danh sách mã giảm giá
router.get('/', couponController.getAllCoupons);

// POST - Tạo mã giảm giá mới
router.post('/', couponController.createCoupon);

// PUT - Cập nhật mã giảm giá
router.put('/:id', couponController.updateCoupon);

// DELETE - Xóa mã giảm giá
router.delete('/:id', couponController.deleteCoupon);

module.exports = router;
