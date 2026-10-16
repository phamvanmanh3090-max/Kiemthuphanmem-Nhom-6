/**
 * ORDER CONTROLLER - Xử lý ĐƠN HÀNG
 * 
 * File này quản lý toàn bộ chức năng đặt hàng:
 * - Kiểm tra và áp dụng mã giảm giá
 * - Tạo đơn hàng mới
 * - Xử lý transaction (trừ tồn kho, xóa giỏ hàng)
 * 
 * Quy trình đặt hàng:
 * 1. User chọn sản phẩm từ giỏ hàng
 * 2. (Tùy chọn) Áp dụng mã giảm giá
 * 3. Nhập thông tin giao hàng
 * 4. Tạo đơn hàng -> Trừ tồn kho -> Xóa giỏ hàng
 */

// backend/server/controllers/orderController.js
const { connectDB, sql } = require('../config/dbConfig');

/**
 * API 1: Kiểm tra và áp dụng mã giảm giá
 * 
 * Quyền truy cập: Public (không cần đăng nhập)
 * 
 * Mục đích: Validate mã giảm giá trước khi đặt hàng
 * 
 * Body:
 * - code: Mã giảm giá (Code)
 * - totalOrderValue: Tổng tiền đơn hàng
 * 
 * Các kiểm tra:
 * 1. Mã có tồn tại không?
 * 2. Mã đã hết hạn chưa? (kiểm tra NgayBatDau và NgayKetThuc)
 * 3. Mã còn lượt sử dụng không? (SoLuong > 0)
 * 4. Đơn hàng đạt giá trị tối thiểu chưa? (DonHangToiThieu)
 * 
 * Return:
 * - success: true/false
 * - discountAmount: Số tiền được giảm
 * - finalTotal: Tổng tiền sau giảm
 * - message: Thông báo kết quả
 */
exports.checkCoupon = async (req, res) => {
    const { code, totalOrderValue } = req.body;

    try {
        if (!code || !totalOrderValue) {
            return res.status(400).json({ 
                success: false, 
                message: 'Thiếu thông tin mã giảm giá hoặc tổng tiền đơn hàng!' 
            });
        }

        const pool = await connectDB();
        const request = pool.request();
        request.input('Code', sql.VarChar, code.toUpperCase());

        // Tìm mã trong DB
        const result = await request.query('SELECT * FROM MaGiamGia WHERE Code = @Code');
        
        if (result.recordset.length === 0) {
            return res.json({ 
                success: false, 
                message: 'Mã giảm giá không tồn tại!' 
            });
        }

        const coupon = result.recordset[0];
        const now = new Date();
        const ngayBatDau = new Date(coupon.NgayBatDau);
        const ngayKetThuc = new Date(coupon.NgayKetThuc);

        // Kiểm tra ngày hết hạn
        if (now < ngayBatDau) {
            return res.json({ 
                success: false, 
                message: 'Mã giảm giá chưa đến ngày sử dụng!' 
            });
        }

        if (now > ngayKetThuc) {
            return res.json({ 
                success: false, 
                message: 'Mã giảm giá đã hết hạn!' 
            });
        }

        // Kiểm tra số lượng
        if (coupon.SoLuong <= 0) {
            return res.json({ 
                success: false, 
                message: 'Mã giảm giá đã hết lượt sử dụng!' 
            });
        }

        // Kiểm tra điều kiện đơn tối thiểu
        if (totalOrderValue < coupon.DonHangToiThieu) {
            return res.json({ 
                success: false, 
                message: `Đơn hàng tối thiểu ${new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(coupon.DonHangToiThieu)} để sử dụng mã này!` 
            });
        }

        // Tính số tiền giảm
        let discountAmount = 0;
        if (coupon.LoaiGiamGia === 'Percentage') {
            discountAmount = (totalOrderValue * coupon.GiaTri) / 100;
        } else {
            discountAmount = coupon.GiaTri;
        }

        // Đảm bảo tiền giảm không vượt quá tổng tiền
        if (discountAmount > totalOrderValue) {
            discountAmount = totalOrderValue;
        }

        const finalTotal = totalOrderValue - discountAmount;

        res.json({
            success: true,
            discountAmount: discountAmount,
            finalTotal: finalTotal,
            message: 'Áp dụng mã giảm giá thành công!'
        });

    } catch (error) {
        console.error('Error checking coupon:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Lỗi server khi kiểm tra mã giảm giá!' 
        });
    }
};

exports.createOrder = async (req, res) => {
    // 1. Nhận listItems và MaGiamGia từ req.body
    const { hoTen, diaChi, soDienThoai, phuongThucTT, listItems, maGiamGia } = req.body;
    const userId = req.user.id;
    const pool = await connectDB();
    const transaction = new sql.Transaction(pool);

    try {
        await transaction.begin(); 

        // Kiểm tra nếu không có listItems hoặc mảng rỗng
        if (!listItems || !Array.isArray(listItems) || listItems.length === 0) {
            throw new Error('Không có sản phẩm nào được chọn!');
        }

        // --- XỬ LÝ SQL ĐỘNG CHO MỆNH ĐỀ IN (...) ---
        // Tạo danh sách tham số: @id0, @id1, @id2...
        const request = new sql.Request(transaction);
        const params = listItems.map((id, index) => `@id${index}`).join(',');

        // Gán giá trị cho từng tham số
        request.input('UserId', sql.Int, userId);
        listItems.forEach((id, index) => {
            request.input(`id${index}`, sql.Int, id);
        });

        // 2. Query Lấy dữ liệu (CHỈ NHỮNG MÓN ĐƯỢC CHỌN)
        // Thêm điều kiện: AND ct.MaBienThe IN (...)
        const cartQuery = `
            SELECT ct.MaBienThe, ct.SoLuong, bt.Gia 
            FROM ChiTietGioHang ct
            JOIN GioHang gh ON ct.MaGioHang = gh.MaGioHang
            JOIN SanPham_BienThe bt ON ct.MaBienThe = bt.MaBienThe
            WHERE gh.MaNguoiDung = @UserId 
            AND ct.MaBienThe IN (${params})  
        `;
        
        const cartItems = await request.query(cartQuery);

        if (cartItems.recordset.length === 0) throw new Error('Giỏ hàng trống hoặc sản phẩm chọn không hợp lệ!');

        let totalAmount = cartItems.recordset.reduce((sum, item) => sum + (item.SoLuong * item.Gia), 0);

        /**
         * BƯỚC 3: Xử lý mã giảm giá (nếu có)
         * - Kiểm tra mã có tồn tại trong database
         * - Validate các điều kiện: thời gian, số lượng, đơn hàng tối thiểu
         * - Tính số tiền được giảm (theo % hoặc số tiền cố định)
         * - Trừ số lượng mã giảm giá (SoLuong - 1)
         */
        let discountAmount = 0;
        if (maGiamGia) {
            try {
                const couponReq = new sql.Request(transaction);
                couponReq.input('Code', sql.VarChar, maGiamGia.toUpperCase());
                const couponResult = await couponReq.query('SELECT * FROM MaGiamGia WHERE Code = @Code');
                
                if (couponResult.recordset.length > 0) {
                    const coupon = couponResult.recordset[0];
                    const now = new Date();
                    const ngayBatDau = new Date(coupon.NgayBatDau);
                    const ngayKetThuc = new Date(coupon.NgayKetThuc);

                    // Validate điều kiện sử dụng mã (phải thỏa mãn TẤT CẢ các điều kiện)
                    if (now >= ngayBatDau && now <= ngayKetThuc && coupon.SoLuong > 0 && totalAmount >= coupon.DonHangToiThieu) {
                        // Tính số tiền giảm dựa trên loại giảm giá
                        // - Percentage: Giảm theo % (ví dụ: 10% của 1,000,000 = 100,000)
                        // - Fixed: Giảm số tiền cố định (ví dụ: 50,000đ)
                        if (coupon.LoaiGiamGia === 'Percentage') {
                            discountAmount = (totalAmount * coupon.GiaTri) / 100;
                        } else {
                            discountAmount = coupon.GiaTri;
                        }

                        // Đảm bảo số tiền giảm không vượt quá tổng tiền đơn hàng
                        // Ví dụ: Nếu đơn 100k mà giảm 150k thì chỉ giảm tối đa 100k
                        if (discountAmount > totalAmount) {
                            discountAmount = totalAmount;
                        }

                        // Trừ số lượng mã còn lại (mỗi lần dùng trừ 1)
                        const updateCouponReq = new sql.Request(transaction);
                        updateCouponReq.input('Code', sql.VarChar, maGiamGia.toUpperCase());
                        await updateCouponReq.query('UPDATE MaGiamGia SET SoLuong = SoLuong - 1 WHERE Code = @Code');
                    }
                }
            } catch (err) {
                console.error('Lỗi khi xử lý mã giảm giá:', err);
                // Không throw error, chỉ log để đơn hàng vẫn được tạo
            }
        }

        // Tính tổng tiền cuối cùng sau khi áp dụng mã giảm giá
        const finalTotal = totalAmount - discountAmount;

        /**
         * BƯỚC 4: Tạo đơn hàng mới (INSERT vào bảng DonHang)
         * - Lưu thông tin khách hàng: Họ tên, địa chỉ, số điện thoại
         * - Lưu tổng tiền SAU GIẢM GIÁ (finalTotal)
         * - Lưu mã giảm giá đã sử dụng (để tra cứu sau này)
         * - Trạng thái mặc định: "Chờ xác nhận"
         * - Sử dụng SCOPE_IDENTITY() để lấy MaDonHang vừa tạo
         * 
         * LÝ DO DÙNG COLLATE Vietnamese_CI_AS:
         * - Đảm bảo không bị lỗi Unicode khi lưu tiếng Việt có dấu
         * - CI = Case Insensitive (không phân biệt hoa thường)
         * - AS = Accent Sensitive (có phân biệt dấu: à ≠ a)
         */
        const orderReq = new sql.Request(transaction);
        orderReq.input('UserId', sql.Int, userId)
                .input('Name', sql.NVarChar, hoTen)
                .input('Addr', sql.NVarChar, diaChi)
                .input('Phone', sql.VarChar, soDienThoai)
                .input('Total', sql.Decimal, finalTotal)  // ✅ Lưu tổng tiền sau giảm
                .input('Method', sql.NVarChar, phuongThucTT)
                .input('Status', sql.NVarChar, 'Chờ xác nhận')
                .input('MaGiamGia', sql.VarChar, maGiamGia || null);  // ✅ Thêm mã giảm giá
        
        const orderRes = await orderReq.query(`
            INSERT INTO DonHang (MaNguoiDung, HoTenNguoiNhan, DiaChiGiaoHang, SoDienThoaiGiaoHang, TongTien, PhuongThucThanhToan, TrangThai, MaGiamGia)
            VALUES (@UserId, @Name COLLATE Vietnamese_CI_AS, @Addr COLLATE Vietnamese_CI_AS, @Phone, @Total, @Method COLLATE Vietnamese_CI_AS, @Status COLLATE Vietnamese_CI_AS, @MaGiamGia);
            SELECT SCOPE_IDENTITY() AS MaDonHang;
        `);
        const newOrderId = orderRes.recordset[0].MaDonHang;

        /**
         * BƯỚC 5: Lưu chi tiết đơn hàng + Trừ tồn kho
         * Duyệt qua từng sản phẩm trong giỏ hàng và:
         * 1. TRỪ TỒN KHO: SoLuongTon = SoLuongTon - SoLuong đã mua
         *    - Sử dụng điều kiện WHERE ... AND SoLuongTon >= @Qty để đảm bảo không bị âm
         *    - Nếu không đủ hàng → rowsAffected = 0 → Throw error → Rollback toàn bộ
         * 2. LƯU CHI TIẾT: Insert vào ChiTietDonHang (MaDonHang, MaBienThe, SoLuong, DonGia)
         * 
         * LƯU Ý: Thao tác này trong TRANSACTION nên:
         * - Nếu 1 sản phẩm hết hàng → Rollback tất cả (đơn hàng không được tạo)
         * - Nếu thành công → Commit tất cả (tồn kho đã bị trừ, đơn hàng đã tạo)
         */
        for (const item of cartItems.recordset) {
            const stockReq = new sql.Request(transaction);
            stockReq.input('Id', sql.Int, item.MaBienThe).input('Qty', sql.Int, item.SoLuong);
            
            // Trừ tồn kho (chỉ trừ nếu còn đủ hàng)
            const updateStock = await stockReq.query(`
                UPDATE SanPham_BienThe SET SoLuongTon = SoLuongTon - @Qty 
                WHERE MaBienThe = @Id AND SoLuongTon >= @Qty
            `);

            // Kiểm tra kết quả: Nếu không update được dòng nào = Hết hàng
            if (updateStock.rowsAffected[0] === 0) {
                throw new Error(`Sản phẩm (ID: ${item.MaBienThe}) không đủ hàng!`);
            }

            const detailReq = new sql.Request(transaction);
            detailReq.input('OrderId', sql.Int, newOrderId)
                     .input('VariantId', sql.Int, item.MaBienThe)
                     .input('Qty', sql.Int, item.SoLuong)
                     .input('Price', sql.Decimal, item.Gia);
            // Lưu chi tiết đơn hàng (sản phẩm nào, số lượng, giá)
            await detailReq.query(`INSERT INTO ChiTietDonHang (MaDonHang, MaBienThe, SoLuong, DonGia) VALUES (@OrderId, @VariantId, @Qty, @Price)`);
        }

        /**
         * BƯỚC 6: Xóa sản phẩm đã đặt khỏi giỏ hàng
         * LƯU Ý QUAN TRỌNG:
         * - CHỈ xóa những sản phẩm nằm trong listItems (đã được chọn để mua)
         * - KHÔNG xóa toàn bộ giỏ hàng (vì user có thể mua một phần)
         * - Sử dụng IN (...) với params động để xác định chính xác món nào cần xóa
         * - Phải tạo request mới vì request cũ đã execute rồi
         */
        const clearReq = new sql.Request(transaction);
        clearReq.input('UserId', sql.Int, userId);
        
        // Gán lại tham số id cho query xóa (giống với params ở bước 2)
        listItems.forEach((id, index) => {
            clearReq.input(`id${index}`, sql.Int, id);
        });

        // Query DELETE chỉ xóa sản phẩm nằm trong IN (...)
        // Ví dụ: Nếu giỏ có 5 món nhưng chỉ mua 3 món thì chỉ xóa 3 món đó
        await clearReq.query(`
            DELETE ct 
            FROM ChiTietGioHang ct 
            JOIN GioHang gh ON ct.MaGioHang = gh.MaGioHang 
            WHERE gh.MaNguoiDung = @UserId 
            AND ct.MaBienThe IN (${params})
        `);

        // Commit transaction: Lưu tất cả thay đổi vào database

        await transaction.commit();
        
        // Set charset UTF-8 cho response để không bị lỗi tiếng Việt
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.json({ message: 'Đặt hàng thành công!', orderId: newOrderId });

    } catch (err) {
        // Nếu có lỗi bất kỳ (hết hàng, database error...) → Rollback toàn bộ
        // Đơn hàng KHÔNG được tạo, tồn kho KHÔNG bị trừ, mã giảm giá KHÔNG bị trừ
        if(transaction) await transaction.rollback();
        res.status(500).json({ message: err.message });
    }
};