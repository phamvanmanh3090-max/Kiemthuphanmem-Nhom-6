/**
 * CART CONTROLLER - Xử lý GIỞ HÀNG
 * 
 * File này quản lý toàn bộ chức năng giỏ hàng của người dùng đã đăng nhập
 * 
 * Cơ chế hoạt động:
 * - Mỗi user có 1 giỏ hàng (bảng GioHang) được tạo khi đăng ký
 * - Chi tiết giỏ hàng lưu trong bảng ChiTietGioHang
 * - Mỗi dòng trong ChiTietGioHang chứa: biến thể sản phẩm + số lượng
 */

const { connectDB, sql } = require('../config/dbConfig');

/**
 * Hàm phụ trợ: Lấy MaGioHang của User
 * 
 * Tại sao cần: API chỉ có userId, cần query để lấy MaGioHang
 * 
 * @param {number} userId - Mã người dùng
 * @param {object} pool - Kết nối database
 * @returns {number|null} - MaGioHang hoặc null nếu không tìm thấy
 */
async function getCartId(userId, pool) {
    if (!pool) {
        throw new Error('Database connection not available');
    }
    const res = await pool.request()
        .input('MaNguoiDung', sql.Int, userId)
        .query('SELECT MaGioHang FROM GioHang WHERE MaNguoiDung = @MaNguoiDung');
    return res.recordset.length ? res.recordset[0].MaGioHang : null;
}

/**
 * API 1: Lấy danh sách giỏ hàng của user
 * 
 * Quyền truy cập: Cần đăng nhập (authMiddleware)
 * 
 * Mục đích: Hiển thị giỏ hàng của user đang login
 * 
 * Return: Mảng các item trong giỏ hàng, mỗi item bao gồm:
 * - Thông tin sản phẩm (tên, ảnh)
 * - Thông tin biến thể (màu, size, giá, tồn kho)
 * - Số lượng trong giỏ
 */
exports.getCart = async (req, res) => {
    try {
        const pool = await connectDB();
        if (!pool) {
            return res.status(500).json({ message: 'Database connection failed' });
        }
        const cartId = await getCartId(req.user.id, pool);
        
        // Nếu user chưa có giỏ hàng (trường hợp lỗi), trả về mảng rỗng
        if (!cartId) return res.json([]);

        // Query JOIN để lấy đầy đủ thông tin:
        // - ChiTietGioHang: số lượng
        // - SanPham_BienThe: giá, ảnh, tồn kho
        // - SanPham: tên sản phẩm
        // - MauSac, KichCo: màu và size
        const result = await pool.request()
            .input('MaGioHang', sql.Int, cartId)
            .query(`
                SELECT 
                    ct.MaChiTietGH, ct.SoLuong, ct.MaBienThe,
                    sp.TenSP, sp.MaSP,
                    ms.TenMauSac, kc.TenKichCo,
                    bt.Gia, bt.HinhAnh, bt.SoLuongTon
                FROM ChiTietGioHang ct
                JOIN SanPham_BienThe bt ON ct.MaBienThe = bt.MaBienThe
                JOIN SanPham sp ON bt.MaSP = sp.MaSP
                LEFT JOIN MauSac ms ON bt.MaMauSac = ms.MaMauSac
                LEFT JOIN KichCo kc ON bt.MaKichCo = kc.MaKichCo
                WHERE ct.MaGioHang = @MaGioHang
            `);
        res.json(result.recordset);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 2: Thêm sản phẩm vào giỏ hàng
 * 
 * Quyền truy cập: Cần đăng nhập
 * 
 * Mục đích: Thêm biến thể sản phẩm vào giỏ
 * 
 * Body:
 * - maBienThe: Mã biến thể cần thêm
 * - soLuong: Số lượng muốn thêm
 * 
 * Logic:
 * - Nếu biến thể đã có trong giỏ: Cộng thêm số lượng
 * - Nếu biến thể chưa có: Tạo mới
 */
exports.addToCart = async (req, res) => {
    try {
        const { maBienThe, soLuong } = req.body;
        const pool = await connectDB();
        if (!pool) {
            return res.status(500).json({ message: 'Database connection failed' });
        }
        const cartId = await getCartId(req.user.id, pool);

        // Bước 1: Kiểm tra biến thể đã tồn tại trong giỏ chưa?
        const checkItem = await pool.request()
            .input('MaGioHang', sql.Int, cartId)
            .input('MaBienThe', sql.Int, maBienThe)
            .query('SELECT * FROM ChiTietGioHang WHERE MaGioHang = @MaGioHang AND MaBienThe = @MaBienThe');

        if (checkItem.recordset.length > 0) {
            // Bước 2a: Biến thể đã có -> Cộng dồn số lượng
            // VD: Đang có 3 cái, thêm 2 cái -> thành 5 cái
            await pool.request()
                .input('MaGioHang', sql.Int, cartId)
                .input('MaBienThe', sql.Int, maBienThe)
                .input('SoLuong', sql.Int, soLuong)
                .query('UPDATE ChiTietGioHang SET SoLuong = SoLuong + @SoLuong WHERE MaGioHang = @MaGioHang AND MaBienThe = @MaBienThe');
        } else {
            // Bước 2b: Biến thể chưa có -> Tạo mới
            await pool.request()
                .input('MaGioHang', sql.Int, cartId)
                .input('MaBienThe', sql.Int, maBienThe)
                .input('SoLuong', sql.Int, soLuong)
                .query('INSERT INTO ChiTietGioHang (MaGioHang, MaBienThe, SoLuong) VALUES (@MaGioHang, @MaBienThe, @SoLuong)');
        }
        res.json({ message: 'Đã thêm vào giỏ' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 3: Cập nhật số lượng trong giỏ
 * 
 * Quyền truy cập: Cần đăng nhập
 * 
 * Mục đích: Thay đổi số lượng của 1 item (không cộng dồn)
 * 
 * Body:
 * - maChiTietGH: ID của chi tiết giỏ hàng
 * - soLuong: Số lượng mới (thay thế hoàn toàn)
 * 
 * VD: Đang có 5 cái, user đổi thành 3 cái -> UPDATE = 3 (không phải 5 + 3)
 */
exports.updateCartItem = async (req, res) => {
    try {
        const { maChiTietGH, soLuong } = req.body;
        const pool = await connectDB();
        if (!pool) {
            return res.status(500).json({ message: 'Database connection failed' });
        }
        await pool.request()
            .input('Id', sql.Int, maChiTietGH)
            .input('Sl', sql.Int, soLuong)
            .query('UPDATE ChiTietGioHang SET SoLuong = @Sl WHERE MaChiTietGH = @Id');
        res.json({ message: 'Đã cập nhật' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 4: Xóa sản phẩm khỏi giỏ hàng
 * 
 * Quyền truy cập: Cần đăng nhập
 * 
 * Mục đích: Xóa 1 item hoàn toàn khỏi giỏ
 * 
 * Params:
 * - id: MaChiTietGH cần xóa
 */
exports.removeCartItem = async (req, res) => {
    try {
        const { id } = req.params;
        const pool = await connectDB();        if (!pool) {
            return res.status(500).json({ message: 'Database connection failed' });
        }        await pool.request()
            .input('Id', sql.Int, id)
            .query('DELETE FROM ChiTietGioHang WHERE MaChiTietGH = @Id');
        res.json({ message: 'Đã xóa sản phẩm' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 5: Gộp giỏ hàng LocalStorage vào Database
 * 
 * Quyền truy cập: Cần đăng nhập
 * 
 * Mục đích: Khi user vừa đăng nhập, gộp giỏ hàng guest vào giỏ hàng user
 * 
 * Lưu ợng:
 * - User chưa đăng nhập: Giỏ hàng lưu trong localStorage
 * - User vừa đăng nhập: Gộp localStorage vào database
 * - Nếu biến thể đã có: Cộng dồn số lượng
 * - Nếu biến thể chưa có: Tạo mới
 * 
 * Body:
 * - items: Mảng [{ maBienThe, soLuong }, ...] từ localStorage
 */
exports.mergeCart = async (req, res) => {
    try {
        const { items } = req.body; // Mảng [{maBienThe, soLuong}]
        if (!items || items.length === 0) return res.json({ message: 'No items' });

        const pool = await connectDB();
        if (!pool) {
            return res.status(500).json({ message: 'Database connection failed' });
        }
        const cartId = await getCartId(req.user.id, pool);

        for (const item of items) {
             const check = await pool.request()
                .input('GH', sql.Int, cartId)
                .input('BT', sql.Int, item.maBienThe)
                .query('SELECT * FROM ChiTietGioHang WHERE MaGioHang = @GH AND MaBienThe = @BT');

            if (check.recordset.length > 0) {
                await pool.request()
                    .input('GH', sql.Int, cartId)
                    .input('BT', sql.Int, item.maBienThe)
                    .input('SL', sql.Int, item.soLuong)
                    .query('UPDATE ChiTietGioHang SET SoLuong = SoLuong + @SL WHERE MaGioHang = @GH AND MaBienThe = @BT');
            } else {
                await pool.request()
                    .input('GH', sql.Int, cartId)
                    .input('BT', sql.Int, item.maBienThe)
                    .input('SL', sql.Int, item.soLuong)
                    .query('INSERT INTO ChiTietGioHang (MaGioHang, MaBienThe, SoLuong) VALUES (@GH, @BT, @SL)');
            }
        }
        res.json({ message: 'Merge thành công' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};