/**
 * ==============================================================
 * AUTH ROUTES - Định tuyến xác thực (Authentication)
 * ==============================================================
 * Base path: /api/auth
 * 
 * Các endpoint:
 * 1. POST /register - Đăng ký tài khoản mới
 * 2. POST /login - Đăng nhập (trả về JWT token)
 * 3. POST /forgot-password - Gửi mã OTP để reset mật khẩu
 * 4. POST /reset-password - Xác thực OTP và đổi mật khẩu mới
 * 
 * Tất cả route không cần authentication (public)
 */
const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');

// Đăng ký tài khoản mới: Email, mật khẩu, họ tên...
router.post('/register', authController.register);

// Đăng nhập: Email + mật khẩu → Trả về JWT token
router.post('/login', authController.login);

// Quên mật khẩu: Gửi email để nhận mã OTP (6 số)
router.post('/forgot-password', authController.forgotPassword);

// Reset mật khẩu: Xác thực OTP + đặt mật khẩu mới
router.post('/reset-password', authController.resetPassword);

module.exports = router;