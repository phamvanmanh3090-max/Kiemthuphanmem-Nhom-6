/**
 * ==============================================================
 * ADMIN ORDER CONTROLLER - Quản lý đơn hàng (Admin)
 * ==============================================================
 * Chức năng:
 * 1. Xem danh sách tất cả đơn hàng (của mọi khách hàng)
 * 2. Cập nhật trạng thái đơn hàng:
 *    - "Chờ xác nhận" → "Chuẩn bị hàng" → "Đang giao" → "Hoàn thành"
 *    - Hoặc: "Đã hủy" (khi khách hủy)
 * 
 * Yêu cầu: Chỉ admin mới truy cập được (adminMiddleware)
 */
const { connectDB, sql } = require('../../config/dbConfig');

/**
 * API 1: Lấy danh sách tất cả đơn hàng (Admin)
 * @route GET /api/admin/orders
 * @middleware adminMiddleware
 * @returns Array<Order> - Danh sách đơn hàng của tất cả khách hàng
 * 
 * Thông tin trả về:
 * - Thông tin đơn hàng: Mã, ngày, trạng thái, tổng tiền, địa chỉ...
 * - Tên khách hàng (JOIN với bảng NguoiDung)
 * - Mã giảm giá (nếu có)
 * - Sắp xếp: Mới nhất trước (ORDER BY NgayDatHang DESC)
 */
exports.getOrders = async (req, res) => {
    try {
        const pool = await connectDB();
        const result = await pool.request().query(`
            SELECT 
                dh.MaDonHang,
                dh.MaNguoiDung,
                dh.HoTenNguoiNhan COLLATE Vietnamese_CI_AS AS HoTenNguoiNhan,
                dh.DiaChiGiaoHang COLLATE Vietnamese_CI_AS AS DiaChiGiaoHang,
                dh.SoDienThoaiGiaoHang,
                dh.NgayDatHang,
                dh.TongTien,
                dh.PhuongThucThanhToan COLLATE Vietnamese_CI_AS AS PhuongThucThanhToan,
                dh.TrangThai COLLATE Vietnamese_CI_AS AS TrangThai,
                dh.MaGiamGia,
                nd.HoTen COLLATE Vietnamese_CI_AS AS TenKhachHang
            FROM DonHang dh
            LEFT JOIN NguoiDung nd ON dh.MaNguoiDung = nd.MaNguoiDung
            ORDER BY dh.NgayDatHang DESC
        `);

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.json(result.recordset);
    } catch (err) {
        console.error('Admin Get Orders Error:', err);
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 2: Cập nhật trạng thái đơn hàng
 * @route PUT /api/admin/orders/:id
 * @param id - Mã đơn hàng
 * @body { TrangThai } - Trạng thái mới
 * @returns { message: 'Cập nhật trạng thái đơn hàng thành công' }
 * 
 * Các trạng thái hợp lệ:
 * - "Chờ xác nhận"
 * - "Chuẩn bị hàng"
 * - "Đang giao"
 * - "Hoàn thành"
 * - "Đã hủy"
 * 
 * LƯU Ý:
 * - Sử dụng COLLATE Vietnamese_CI_AS cho tiếng Việt
 * - Admin có thể thay đổi trạng thái tùy ý (khác với user chỉ hủy được)
 */
exports.updateOrderStatus = async (req, res) => {
    const { id } = req.params;
    const { TrangThai } = req.body || {};

    if (!TrangThai) {
        return res.status(400).json({ message: 'Thiếu trạng thái đơn hàng' });
    }

    try {
        const pool = await connectDB();
        const request = pool.request();
        request
            .input('Id', sql.Int, id)
            .input('TrangThai', sql.NVarChar, TrangThai);

        const result = await request.query(`
            UPDATE DonHang
            SET TrangThai = @TrangThai COLLATE Vietnamese_CI_AS
            WHERE MaDonHang = @Id;

            SELECT @@ROWCOUNT AS AffectedRows;
        `);

        const affected = result.recordset[0]?.AffectedRows || 0;
        if (affected === 0) {
            return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
        }

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.json({ message: 'Cập nhật trạng thái đơn hàng thành công' });
    } catch (err) {
        console.error('Admin Update Order Status Error:', err);
        res.status(500).json({ message: err.message });
    }
};


