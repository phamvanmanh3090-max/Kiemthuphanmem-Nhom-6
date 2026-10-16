/**
 * REVIEW CONTROLLER - Xử lý ĐÁNH GIÁ SẢN PHẨM
 * 
 * File này quản lý chức năng đánh giá (review) sản phẩm của khách hàng
 * Bao gồm: Xem đánh giá và viết đánh giá
 */

const { connectDB, sql } = require('../config/dbConfig');

/**
 * API 1: Lấy danh sách đánh giá của một sản phẩm
 * 
 * Quyền truy cập: Public (không cần đăng nhập)
 * 
 * Mục đích: Hiển thị các đánh giá trên trang chi tiết sản phẩm
 * 
 * Params:
 * - productId: Mã sản phẩm (MaSP)
 * 
 * Return: Danh sách đánh giá (số sao, bình luận, tên người đánh giá, ngày)
 */
exports.getReviewsByProduct = async (req, res) => {
    try {
        const { productId } = req.params;
        const pool = await connectDB();

        const result = await pool.request()
            .input('MaSP', sql.Int, productId)
            .query(`
                SELECT 
                    dg.MaDanhGia, dg.SoSao, dg.BinhLuan, dg.NgayDanhGia,
                    nd.HoTen
                FROM DanhGia dg
                JOIN NguoiDung nd ON dg.MaNguoiDung = nd.MaNguoiDung
                WHERE dg.MaSP = @MaSP
                ORDER BY dg.NgayDanhGia DESC
            `);

        res.json(result.recordset);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 2: Thêm đánh giá mới
 * 
 * Quyền truy cập: Cần đăng nhập (authMiddleware)
 * 
 * Mục đích: Cho phép khách hàng đánh giá sản phẩm
 * 
 * Body:
 * - productId: Mã sản phẩm
 * - soSao: Điểm đánh giá (1-5 sao)
 * - binhLuan: Nội dung đánh giá
 * 
 * Validation:
 * - Số sao phải trong khoảng 1-5
 * 
 * Lưu ý: Hiện tại chưa kiểm tra user đã mua hàng chưa
 * (Có thể thêm logic kiểm tra sau)
 */
exports.addReview = async (req, res) => {
    try {
        const { productId, soSao, binhLuan } = req.body;
        const userId = req.user.id;

        // Validation: Kiểm tra số sao hợp lệ
        if (!soSao || soSao < 1 || soSao > 5) {
            return res.status(400).json({ message: 'Số sao phải từ 1 đến 5' });
        }

        const pool = await connectDB();
        
        // (Tùy chọn) Kiểm tra xem user đã mua hàng chưa mới cho đánh giá
        // Ở đây mình làm đơn giản là cho đánh giá luôn
        
        await pool.request()
            .input('MaSP', sql.Int, productId)
            .input('MaNguoiDung', sql.Int, userId)
            .input('SoSao', sql.Int, soSao)
            .input('BinhLuan', sql.NText, binhLuan)
            .query(`
                INSERT INTO DanhGia (MaSP, MaNguoiDung, SoSao, BinhLuan)
                VALUES (@MaSP, @MaNguoiDung, @SoSao, @BinhLuan)
            `);

        res.json({ message: 'Cảm ơn bạn đã đánh giá!' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};