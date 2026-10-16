/**
 * ==============================================================
 * AUTH MIDDLEWARE - Xác thực JWT Token
 * ==============================================================
 * Chức năng:
 * - Kiểm tra JWT token trong header Authorization
 * - Giải mã token và lấy thông tin user (id, email, role)
 * - Lưu thông tin vào req.user để các API sử dụng
 * 
 * Sử dụng:
 * - Áp dụng cho các route cần authentication:
 *   + GET /api/user/profile
 *   + POST /api/cart/add
 *   + POST /api/orders/create
 *   + ...
 * 
 * Format token: "Bearer <JWT_TOKEN>"
 * Secret key: Lưu trong process.env.JWT_SECRET
 */
const jwt = require('jsonwebtoken');

module.exports = function (req, res, next) {
    // Lấy token từ header Authorization
    const token = req.header('Authorization');
    
    // Nếu không có token → Từ chối truy cập (401 Unauthorized)
    if (!token) return res.status(401).json({ message: 'Không có token, từ chối truy cập' });

    try {
        // Token thường có dạng "Bearer <token>" nên phải loại bỏ "Bearer "
        const decoded = jwt.verify(token.replace('Bearer ', ''), process.env.JWT_SECRET);
        
        // Lưu thông tin user vào req.user (các API sau sẽ dùng req.user.id, req.user.email)
        req.user = decoded;
        
        // Cho phép tiếp tục vào API tiếp theo
        next();
    } catch (e) {
        // Token không hợp lệ (hết hạn, sai secret, bị giả mạo...)
        res.status(400).json({ message: 'Token không hợp lệ' });
    }
};