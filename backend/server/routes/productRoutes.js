/**
 * ==============================================================
 * PRODUCT ROUTES - Định tuyến sản phẩm (Client)
 * ==============================================================
 * Base path: /api/products
 * 
 * Các endpoint:
 * 1. GET /master-data - Lấy danh mục, màu sắc, kích cỡ cho filter
 * 2. GET /categories - Lấy danh sách danh mục (cho menu)
 * 3. GET / - Lấy danh sách sản phẩm (có filter, search, sort, pagination)
 * 4. GET /:id - Lấy chi tiết sản phẩm (header + các biến thể)
 * 5. POST /variants - Lấy thông tin các biến thể theo danh sách ID (cho giỏ hàng guest)
 * 
 * Tất cả route không cần authentication (public)
 */
const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');

// Lấy master data cho dropdowns (categories, colors, sizes)
router.get('/master-data', productController.getMasterData);

// Lấy danh sách categories (cho menu navigation)
router.get('/categories', productController.getCategories);

// Lấy danh sách sản phẩm (có filter, search, sort)
router.get('/', productController.getProducts);

// Lấy chi tiết 1 sản phẩm (header + variants)
router.get('/:id', productController.getProductDetail);

// Lấy thông tin các biến thể theo danh sách ID (cho giỏ hàng guest)
router.post('/variants', productController.getVariantsByIds);

module.exports = router;