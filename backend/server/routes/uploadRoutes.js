/**
 * ==============================================================
 * UPLOAD ROUTES - Định tuyến upload file
 * ==============================================================
 * Base path: /api/upload
 * 
 * Các endpoint:
 * 1. POST /images - Upload nhiều ảnh (admin only)
 * 2. POST /image - Upload 1 ảnh (admin only)
 * 
 * Yêu cầu:
 * - Chỉ Admin mới upload được (adminMiddleware)
 * - Chỉ chấp nhận file ảnh (jpg, jpeg, png, gif, webp)
 * - Giới hạn kích thước: 5MB/file
 * - Lưu vào thư mục: backend/uploads/
 */
const express = require('express');
const router = express.Router();
const uploadController = require('../controllers/uploadController');
const adminMiddleware = require('../middleware/adminMiddleware');

// Upload nhiều ảnh cùng lúc (admin only)
// Sử dụng cho thêm nhiều ảnh sản phẩm
router.post('/images', adminMiddleware, ...uploadController.uploadMultipleImages);

// Upload 1 ảnh (admin only)
// Sử dụng cho avatar, logo...
router.post('/image', adminMiddleware, ...uploadController.uploadImage);

module.exports = router;