/**
 * ==============================================================
 * USER ROUTES - Định tuyến quản lý user
 * ==============================================================
 * Base path: /api/user
 * 
 * Các endpoint:
 * 1. GET /profile - Xem thông tin profile + danh sách địa chỉ
 * 2. POST /address - Thêm địa chỉ mới
 * 3. PUT /address/default/:addressId - Set địa chỉ mặc định
 * 4. DELETE /address/:addressId - Xóa địa chỉ
 * 5. GET /orders - Xem lịch sử đơn hàng
 * 6. PUT /profile - Cập nhật thông tin cá nhân
 * 7. PUT /orders/:id/cancel - Hủy đơn hàng
 * 8. PUT /change-password - Đổi mật khẩu
 * 
 * TẤT CẢ routes yêu cầu authentication (authMiddleware)
 */
const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const authMiddleware = require('../middleware/authMiddleware');

// Tất cả API dưới đây đều cần đăng nhập
router.use(authMiddleware);

// Xem thông tin profile (user info + addresses)
router.get('/profile', userController.getProfile);

// Thêm địa chỉ mới
router.post('/address', userController.addAddress);

// Set địa chỉ mặc định
router.put('/address/default/:addressId', userController.setDefaultAddress);

// Xóa địa chỉ
router.delete('/address/:addressId', userController.deleteAddress);

// Xem lịch sử đơn hàng
router.get('/orders', userController.getOrderHistory);

// Cập nhật thông tin cá nhân (họ tên, số điện thoại)
router.put('/profile', userController.updateProfile);

// Hủy đơn hàng (chỉ hủy được đơn "Chờ xác nhận")
router.put('/orders/:id/cancel', userController.cancelOrder);

// Đổi mật khẩu
router.put('/change-password', userController.changePassword);

module.exports = router;