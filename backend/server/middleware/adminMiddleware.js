/**
 * ==============================================================
 * ADMIN MIDDLEWARE - Xác thực Admin
 * ==============================================================
 * Chức năng:
 * - Kiểm tra JWT token (giống authMiddleware)
 * - Kiểm tra role/VaiTro có phải là "Admin" không
 * - Từ chối truy cập nếu không phải Admin (403 Forbidden)
 * 
 * Sử dụng:
 * - Áp dụng cho các route admin:
 *   + GET /api/admin/orders
 *   + PUT /api/admin/orders/:id
 *   + POST /api/admin/coupons
 *   + GET /api/admin/reports/revenue
 *   + ...
 * 
 * LƯU Ý:
 * - Middleware này GIỐNG authMiddleware + Kiểm tra thêm role
 * - Nếu user thường truy cập → 403 Forbidden
 * - Chỉ Admin mới được phép tiếp tục
 */
const jwt = require('jsonwebtoken');

module.exports = function (req, res, next) {
    // Lấy token từ header Authorization
    const token = req.header('Authorization');
    if (!token) {
        return res.status(401).json({ message: 'Không có token, từ chối truy cập' });
    }

    try {
        // Token thường có dạng "Bearer <token>" nên phải loại bỏ "Bearer "
        const decoded = jwt.verify(token.replace('Bearer ', ''), process.env.JWT_SECRET);

        // Lưu payload vào req.user (tương tự authMiddleware)
        req.user = decoded;

        // Kiểm tra role / VaiTro (tùy cách đặt tên trong JWT payload)
        const role = decoded.role || decoded.VaiTro;
        if (role !== 'Admin') {
            // 403 Forbidden: Token hợp lệ nhưng không có quyền
            return res.status(403).json({ message: 'Bạn không có quyền truy cập (Admin only)' });
        }

        // Cho phép tiếp tục vào API tiếp theo
        next();
    } catch (e) {
        // Token không hợp lệ (hết hạn, sai secret, bị giả mạo...)
        return res.status(400).json({ message: 'Token không hợp lệ' });
    }
};


