/**
 * ==============================================================
 * CART ROUTES - Định tuyến giỏ hàng
 * ==============================================================
 * Base path: /api/cart
 * 
 * Các endpoint:
 * 1. GET / - Xem giỏ hàng của user
 * 2. POST /add - Thêm sản phẩm vào giỏ (cộng dồn số lượng)
 * 3. POST /merge - Merge giỏ localStorage vào database khi login
 * 4. PUT /update - Cập nhật số lượng (thay thế, không cộng dồn)
 * 5. DELETE /:id - Xóa một món khỏi giỏ
 * 
 * TẤT CẢ routes yêu cầu authentication (authMiddleware)
 */
const express = require('express');
const router = express.Router();
const cartController = require('../controllers/cartController');
const authMiddleware = require('../middleware/authMiddleware');

// Bắt buộc đăng nhập cho tất cả API giỏ hàng
router.use(authMiddleware);

// Xem giỏ hàng hiện tại
router.get('/', cartController.getCart);

// Thêm sản phẩm vào giỏ (cộng dồn số lượng nếu đã có)
router.post('/add', cartController.addToCart);

// Merge giỏ localStorage vào database (khi vừa login)
router.post('/merge', cartController.mergeCart);

// Cập nhật số lượng (THAY THẾ, không cộng dồn)
router.put('/update', cartController.updateCartItem);

// Xóa 1 món khỏi giỏ hàng
router.delete('/:id', cartController.removeCartItem);

module.exports = router;