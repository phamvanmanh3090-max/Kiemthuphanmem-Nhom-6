/**
 * ==============================================================
 * REVIEW ROUTES - Định tuyến đánh giá sản phẩm
 * ==============================================================
 * Base path: /api/reviews
 * 
 * Các endpoint:
 * 1. GET /:productId - Xem đánh giá của sản phẩm (public)
 * 2. POST / - Viết đánh giá mới (cần login)
 * 
 * Phân quyền:
 * - GET: Public - Bất kỳ ai cũng xem được
 * - POST: Private - Phải đăng nhập mới viết được
 */
const express = require('express');
const router = express.Router();
const reviewController = require('../controllers/reviewController');
const authMiddleware = require('../middleware/authMiddleware');

// Public: Xem đánh giá của sản phẩm (không cần login)
router.get('/:productId', reviewController.getReviewsByProduct);

// Private: Viết đánh giá (Cần đăng nhập)
router.post('/', authMiddleware, reviewController.addReview);

module.exports = router;