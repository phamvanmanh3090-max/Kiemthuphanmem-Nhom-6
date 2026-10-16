/**
 * ==============================================================
 * ADMIN REPORT ROUTES - Định tuyến báo cáo (Admin)
 * ==============================================================
 * Base path: /api/admin/reports
 * 
 * Các endpoint:
 * 1. GET /revenue - Báo cáo doanh thu (theo ngày/tuần/tháng/tùy chọn)
 * 2. GET /order-details - Chi tiết đơn hàng trong khoảng thời gian
 * 
 * TẤT CẢ routes yêu cầu: authMiddleware + adminMiddleware
 * 
 * Query parameters cho /revenue:
 * - type: "day" | "week" | "month" | "custom"
 * - startDate: (nếu type = "custom")
 * - endDate: (nếu type = "custom")
 */
const express = require('express');
const router = express.Router();
const reportController = require('../../controllers/admin/reportController');
const authMiddleware = require('../../middleware/authMiddleware');
const adminMiddleware = require('../../middleware/adminMiddleware');

// Bảo vệ tất cả các route bằng authentication và admin check
router.use(authMiddleware);
router.use(adminMiddleware);

// GET /api/admin/reports/revenue - Lấy dữ liệu báo cáo doanh thu
router.get('/revenue', reportController.getRevenue);

// GET /api/admin/reports/order-details - Lấy chi tiết đơn hàng
router.get('/order-details', reportController.getOrderDetails);

module.exports = router;
