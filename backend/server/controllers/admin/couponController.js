/**
 * ==============================================================
 * ADMIN COUPON CONTROLLER - Quản lý mã giảm giá (Admin)
 * ==============================================================
 * Chức năng CRUD:
 * 1. Lấy danh sách mã giảm giá (getAllCoupons)
 * 2. Tạo mã giảm giá mới (createCoupon)
 * 3. Cập nhật mã giảm giá (updateCoupon)
 * 4. Xóa mã giảm giá (deleteCoupon)
 * 
 * Loại giảm giá:
 * - Percentage: Giảm theo % (ví dụ: 10%)
 * - Fixed: Giảm số tiền cố định (ví dụ: 50,000đ)
 * 
 * Trạng thái (tự động tính):
 * - "Chưa diễn ra": Ngày hiện tại < Ngày bắt đầu
 * - "Hoạt động": Trong khoảng thời gian & còn số lượng
 * - "Hết hạn": Quá ngày kết thúc hoặc số lượng = 0
 */
const { connectDB, sql } = require('../../config/dbConfig');

/**
 * API 1: Lấy danh sách tất cả mã giảm giá
 * @route GET /api/admin/coupons
 * @returns { success: true, data: Array<Coupon> }
 * 
 * Mỗi coupon bao gồm:
 * - MaCoupon, Code, MoTa, LoaiGiamGia, GiaTri, DonHangToiThieu
 * - NgayBatDau, NgayKetThuc, SoLuong
 * - TrangThai (tính tự động dựa trên ngày và số lượng)
 * 
 * Logic tính trạng thái:
 * - Chưa diễn ra: now < NgayBatDau
 * - Hoạt động: now trong [NgayBatDau, NgayKetThuc] và SoLuong > 0
 * - Hết hạn: now > NgayKetThuc hoặc SoLuong = 0
 */
exports.getAllCoupons = async (req, res) => {
    try {
        const pool = await connectDB();
        const result = await pool.request().query(`
            SELECT 
                MaCoupon,
                Code,
                MoTa,
                LoaiGiamGia,
                GiaTri,
                DonHangToiThieu,
                NgayBatDau,
                NgayKetThuc,
                SoLuong
            FROM MaGiamGia
            ORDER BY NgayKetThuc DESC
        `);

        // Tính toán trạng thái cho mỗi mã
        const now = new Date();
        const coupons = result.recordset.map(coupon => {
            let trangThai = 'Hoạt động';
            const ngayBatDau = new Date(coupon.NgayBatDau);
            const ngayKetThuc = new Date(coupon.NgayKetThuc);

            if (now < ngayBatDau) {
                trangThai = 'Chưa diễn ra';
            } else if (now > ngayKetThuc || coupon.SoLuong <= 0) {
                trangThai = 'Hết hạn';
            }

            return {
                ...coupon,
                TrangThai: trangThai
            };
        });

        res.json({ success: true, data: coupons });
    } catch (error) {
        console.error('Error getting coupons:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * API 2: Tạo mã giảm giá mới
 * @route POST /api/admin/coupons
 * @body { Code, MoTa, LoaiGiamGia, GiaTri, DonHangToiThieu, NgayBatDau, NgayKetThuc, SoLuong }
 * @returns { success: true, message: 'Tạo mã giảm giá thành công!' }
 * 
 * Validation:
 * 1. Kiểm tra đầy đủ thông tin bắt buộc
 * 2. GiaTri > 0
 * 3. NgayKetThuc > NgayBatDau
 * 4. Nếu LoaiGiamGia = "Percentage" → GiaTri <= 100
 * 5. Code chưa tồn tại (unique)
 * 
 * LƯU Ý:
 * - Code tự động chuyển thành chữ HOA (toUpperCase)
 * - Code là unique key trong database
 */
exports.createCoupon = async (req, res) => {
    const { Code, MoTa, LoaiGiamGia, GiaTri, DonHangToiThieu, NgayBatDau, NgayKetThuc, SoLuong } = req.body;

    try {
        // Validation
        if (!Code || !LoaiGiamGia || !GiaTri || !NgayBatDau || !NgayKetThuc || !SoLuong) {
            return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ thông tin!' });
        }

        if (GiaTri <= 0) {
            return res.status(400).json({ success: false, message: 'Giá trị giảm phải lớn hơn 0!' });
        }

        const startDate = new Date(NgayBatDau);
        const endDate = new Date(NgayKetThuc);
        if (endDate <= startDate) {
            return res.status(400).json({ success: false, message: 'Ngày kết thúc phải sau ngày bắt đầu!' });
        }

        if (LoaiGiamGia === 'Percentage' && GiaTri > 100) {
            return res.status(400).json({ success: false, message: 'Giá trị giảm theo % không được vượt quá 100!' });
        }

        const pool = await connectDB();

        // Kiểm tra Code đã tồn tại chưa
        const checkRequest = pool.request();
        checkRequest.input('Code', sql.VarChar, Code.toUpperCase());
        const checkResult = await checkRequest.query('SELECT * FROM MaGiamGia WHERE Code = @Code');
        
        if (checkResult.recordset.length > 0) {
            return res.status(400).json({ success: false, message: 'Mã Code đã tồn tại!' });
        }

        // Insert mã mới
        const insertRequest = pool.request();
        insertRequest.input('Code', sql.VarChar, Code.toUpperCase());
        insertRequest.input('MoTa', sql.NVarChar, MoTa || '');
        insertRequest.input('LoaiGiamGia', sql.NVarChar, LoaiGiamGia);
        insertRequest.input('GiaTri', sql.Decimal(18, 2), GiaTri);
        insertRequest.input('DonHangToiThieu', sql.Decimal(18, 2), DonHangToiThieu || 0);
        insertRequest.input('NgayBatDau', sql.DateTime, NgayBatDau);
        insertRequest.input('NgayKetThuc', sql.DateTime, NgayKetThuc);
        insertRequest.input('SoLuong', sql.Int, SoLuong);

        await insertRequest.query(`
            INSERT INTO MaGiamGia (Code, MoTa, LoaiGiamGia, GiaTri, DonHangToiThieu, NgayBatDau, NgayKetThuc, SoLuong)
            VALUES (@Code, @MoTa, @LoaiGiamGia, @GiaTri, @DonHangToiThieu, @NgayBatDau, @NgayKetThuc, @SoLuong)
        `);

        res.status(201).json({ success: true, message: 'Tạo mã giảm giá thành công!' });
    } catch (error) {
        console.error('Error creating coupon:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * API 3: Cập nhật mã giảm giá
 * @route PUT /api/admin/coupons/:id
 * @param id - MaCoupon
 * @body { MoTa, DonHangToiThieu, NgayBatDau, NgayKetThuc, SoLuong }
 * @returns { success: true, message: 'Cập nhật mã giảm giá thành công!' }
 * 
 * LƯU Ý:
 * - KHÔNG cho phép sửa Code, LoaiGiamGia, GiaTri (các thuộc tính cốt lõi)
 * - Chỉ sửa: Mô tả, điều kiện, thời gian, số lượng
 * - Validation: NgayKetThuc > NgayBatDau
 */
exports.updateCoupon = async (req, res) => {
    const { id } = req.params;
    const { MoTa, DonHangToiThieu, NgayBatDau, NgayKetThuc, SoLuong } = req.body;

    try {
        // Validation
        if (!NgayBatDau || !NgayKetThuc || SoLuong === undefined) {
            return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ thông tin!' });
        }

        const startDate = new Date(NgayBatDau);
        const endDate = new Date(NgayKetThuc);
        if (endDate <= startDate) {
            return res.status(400).json({ success: false, message: 'Ngày kết thúc phải sau ngày bắt đầu!' });
        }

        const pool = await connectDB();
        const updateRequest = pool.request();
        
        updateRequest.input('MaCoupon', sql.Int, id);
        updateRequest.input('MoTa', sql.NVarChar, MoTa || '');
        updateRequest.input('DonHangToiThieu', sql.Decimal(18, 2), DonHangToiThieu || 0);
        updateRequest.input('NgayBatDau', sql.DateTime, NgayBatDau);
        updateRequest.input('NgayKetThuc', sql.DateTime, NgayKetThuc);
        updateRequest.input('SoLuong', sql.Int, SoLuong);

        const result = await updateRequest.query(`
            UPDATE MaGiamGia
            SET MoTa = @MoTa,
                DonHangToiThieu = @DonHangToiThieu,
                NgayBatDau = @NgayBatDau,
                NgayKetThuc = @NgayKetThuc,
                SoLuong = @SoLuong
            WHERE MaCoupon = @MaCoupon
        `);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy mã giảm giá!' });
        }

        res.json({ success: true, message: 'Cập nhật mã giảm giá thành công!' });
    } catch (error) {
        console.error('Error updating coupon:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * API 4: Xóa mã giảm giá
 * @route DELETE /api/admin/coupons/:id
 * @param id - MaCoupon
 * @returns { success: true, message: 'Xóa mã giảm giá thành công!' }
 * 
 * Chú ý:
 * - Nên kiểm tra xem mã đã được sử dụng trong đơn hàng chưa
 * - Nếu đã dùng, nên "vô hiệu hóa" (set SoLuong = 0) thay vì xóa
 * - Hiện tại: Xóa trực tiếp (hard delete)
 */
exports.deleteCoupon = async (req, res) => {
    const { id } = req.params;

    try {
        const pool = await connectDB();
        const deleteRequest = pool.request();
        deleteRequest.input('MaCoupon', sql.Int, id);

        const result = await deleteRequest.query('DELETE FROM MaGiamGia WHERE MaCoupon = @MaCoupon');

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy mã giảm giá!' });
        }

        res.json({ success: true, message: 'Xóa mã giảm giá thành công!' });
    } catch (error) {
        console.error('Error deleting coupon:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};
