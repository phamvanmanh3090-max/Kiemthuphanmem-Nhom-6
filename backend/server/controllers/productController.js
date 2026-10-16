// backend/server/controllers/productController.js
// File này chứa các API xử lý nghiệp vụ liên quan đến PRODUCT (Sản phẩm)

const { connectDB, sql } = require('../config/dbConfig');

/**
 * API 1: Lấy danh sách sản phẩm có phân trang, tìm kiếm và lọc
 * 
 * Mục đích: Hiển thị danh sách sản phẩm trên trang chủ và trang tìm kiếm
 * 
 * Query Parameters:
 * - category: Lọc theo danh mục (bao gồm cả danh mục con)
 * - keyword: Tìm kiếm theo tên sản phẩm
 * - sort: Sắp xếp (price_asc, price_desc, oldest, hoặc mặc định mới nhất)
 * - minPrice: Giá tối thiểu
 * - maxPrice: Giá tối đa
 * 
 * Return: Danh sách sản phẩm với ảnh đại diện và giá hiển thị
 */
exports.getProducts = async (req, res) => {
    try {
        console.log('🔍 getProducts called with params:', req.query);
        
        // Kết nối database
        const pool = await connectDB();
        
        // Lấy các tham số lọc từ query string
        const { category, keyword, sort, minPrice, maxPrice } = req.query; 

        const request = pool.request();

        // Query SQL cơ bản để lấy sản phẩm
        // Sử dụng OUTER APPLY để lấy biến thể đại diện (biến thể có giá thấp nhất)
        let query = `
            SELECT 
                sp.MaSP, sp.TenSP, sp.TrangThai, sp.MaDanhMuc,
                dm.TenDanhMuc,
                bt_dai_dien.Gia as GiaHienThi,
                -- Lấy ảnh đầu tiên từ chuỗi ảnh phân tách bằng dấu phẩy
                CASE 
                    WHEN bt_dai_dien.HinhAnh IS NOT NULL AND LEN(bt_dai_dien.HinhAnh) > 0
                    THEN LEFT(bt_dai_dien.HinhAnh, CHARINDEX(',', bt_dai_dien.HinhAnh + ',') - 1)
                    ELSE ''
                END as AnhDaiDien,
                bt_dai_dien.MaBienThe
            FROM SanPham sp
            LEFT JOIN DanhMuc dm ON sp.MaDanhMuc = dm.MaDanhMuc
            -- OUTER APPLY: Lấy biến thể đại diện (ưu tiên giá thấp nhất)
            OUTER APPLY (
                SELECT TOP 1 MaBienThe, Gia, HinhAnh 
                FROM SanPham_BienThe 
                WHERE MaSP = sp.MaSP AND SoLuongTon > 0
                ORDER BY MaBienThe ASC
            ) bt_dai_dien
            WHERE sp.TrangThai = N'Đang bán'
        `;

        // ===== XỬ LÝ CÁC ĐIỀU KIỆN LỌC =====
        
        // Điều kiện 1: Tìm kiếm theo từ khóa (tên sản phẩm)
        // Sử dụng LIKE %keyword% để tìm kiếm gần đúng
        if (keyword) {
            query += ` AND sp.TenSP LIKE @Keyword`;
            request.input('Keyword', sql.NVarChar, `%${keyword}%`);
        }

        // Điều kiện 2: Lọc theo danh mục
        // Quan trọng: Bao gồm cả sản phẩm thuộc danh mục con (sử dụng EXISTS subquery)
        if (category) {
            console.log(`🔍 Filtering by category: ${category}`);
            query += ` AND (sp.MaDanhMuc = @Category OR EXISTS (
                SELECT 1 FROM DanhMuc dm_child 
                WHERE dm_child.MaDanhMucCha = @Category 
                AND sp.MaDanhMuc = dm_child.MaDanhMuc
            ))`;
            request.input('Category', sql.Int, category);
        }

        // Điều kiện 3: Lọc theo khoảng giá
        // MinPrice: Giá tối thiểu
        if (minPrice) {
            query += ` AND bt_dai_dien.Gia >= @MinPrice`;
            request.input('MinPrice', sql.Decimal, minPrice);
        }
        // MaxPrice: Giá tối đa
        if (maxPrice) {
            query += ` AND bt_dai_dien.Gia <= @MaxPrice`;
            request.input('MaxPrice', sql.Decimal, maxPrice);
        }

        // ===== XỬ LÝ SẮP XẾP =====
        // Cho phép người dùng sắp xếp theo giá hoặc ngày tạo
        switch (sort) {
            case 'price_asc': // Giá tăng dần
                query += ` ORDER BY bt_dai_dien.Gia ASC`;
                break;
            case 'price_desc': // Giá giảm dần
                query += ` ORDER BY bt_dai_dien.Gia DESC`;
                break;
            case 'oldest': // Cũ nhất
                query += ` ORDER BY sp.NgayTao ASC`;
                break;
            default: // Mặc định: Mới nhất
                query += ` ORDER BY sp.NgayTao DESC`;
                break;
        }

        // Thực thi query và lấy kết quả
        const result = await request.query(query);
        console.log(`📦 Found ${result.recordset.length} products for query:`, { category, keyword, sort, minPrice, maxPrice });
        
        // Log debug: Hiển thị danh sách sản phẩm khi lọc theo danh mục
        if (category && result.recordset.length > 0) {
            console.log(`📋 Products in category ${category}:`, result.recordset.map(p => ({
                id: p.MaSP,
                name: p.TenSP,
                categoryId: p.MaDanhMuc,
                categoryName: p.TenDanhMuc
            })));
        }
        
        res.json(result.recordset);

    } catch (err) {
        console.error("Lỗi lấy sản phẩm:", err);
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 2: Lấy chi tiết sản phẩm
 * 
 * Mục đích: Hiển thị trang chi tiết sản phẩm với đầy đủ thông tin và các biến thể
 * 
 * Params: id - Mã sản phẩm (MaSP)
 * 
 * Return: 
 * - Thông tin sản phẩm (tên, mô tả, danh mục...)
 * - Danh sách biến thể (màu sắc, kích cỡ, giá, tồn kho, ảnh)
 */
exports.getProductDetail = async (req, res) => {
    try {
        const { id } = req.params;
        const pool = await connectDB();

        // Bước 1: Lấy thông tin tổng quát của sản phẩm (header)
        // Bao gồm: Tên, mô tả, trạng thái, tên danh mục
        const spQuery = await pool.request()
            .input('MaSP', sql.Int, id)
            .query(`
                SELECT sp.*, dm.TenDanhMuc 
                FROM SanPham sp 
                LEFT JOIN DanhMuc dm ON sp.MaDanhMuc = dm.MaDanhMuc
                WHERE sp.MaSP = @MaSP
            `);

        if (spQuery.recordset.length === 0) {
            return res.status(404).json({ message: 'Sản phẩm không tồn tại' });
        }

        const productInfo = spQuery.recordset[0];

        // Bước 2: Lấy danh sách tất cả biến thể của sản phẩm
        // Mỗi biến thể = 1 sự kết hợp của Màu sắc + Kích cỡ
        // VD: Áo màu Đỏ size M, Áo màu Đỏ size L...
        const btQuery = await pool.request()
            .input('MaSP', sql.Int, id)
            .query(`
                SELECT 
                    bt.MaBienThe as variantId,
                    ms.TenMauSac as color,
                    kc.TenKichCo as size,
                    bt.Gia as price,
                    bt.SoLuongTon as stock,
                    bt.HinhAnh as image
                FROM SanPham_BienThe bt
                LEFT JOIN MauSac ms ON bt.MaMauSac = ms.MaMauSac
                LEFT JOIN KichCo kc ON bt.MaKichCo = kc.MaKichCo
                WHERE bt.MaSP = @MaSP
            `);

        res.json({
            id: productInfo.MaSP,
            name: productInfo.TenSP,
            desc: productInfo.MoTa,
            category: productInfo.TenDanhMuc,
            variants: btQuery.recordset
        });

    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 3: Lấy Master Data (Dữ liệu tham chiếu)
 * 
 * Mục đích: Cung cấp dữ liệu cho dropdown/filter trên frontend
 * 
 * Return:
 * - categories: Danh sách tất cả danh mục sản phẩm
 * - colors: Danh sách màu sắc có sẵn
 * - sizes: Danh sách kích cỡ có sẵn
 * 
 * Dùng cho: Bộ lọc sản phẩm, form thêm/sửa sản phẩm (admin)
 */
exports.getMasterData = async (req, res) => {
    try {
        const pool = await connectDB();
        const cats = await pool.request().query('SELECT * FROM DanhMuc');
        const colors = await pool.request().query('SELECT * FROM MauSac');
        const sizes = await pool.request().query('SELECT * FROM KichCo');

        res.json({
            categories: cats.recordset,
            colors: colors.recordset,
            sizes: sizes.recordset
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 4: Lấy chi tiết nhiều biến thể theo danh sách ID
 * 
 * Mục đích: Dùng cho giỏ hàng Guest (chưa đăng nhập)
 * Khi chưa đăng nhập, giỏ hàng lưu trong localStorage của browser
 * API này lấy thông tin chi tiết của các biến thể để hiển thị
 * 
 * Body: { ids: [1, 2, 3, ...] } - Mảng các MaBienThe
 * 
 * Return: Thông tin chi tiết các biến thể (giá, tên, ảnh, tồn kho...)
 */
exports.getVariantsByIds = async (req, res) => {
    try {
        const { ids } = req.body; 
        if (!ids || ids.length === 0) return res.json([]);

        const pool = await connectDB();
        const request = pool.request();

        // Tạo danh sách tham số động cho mệnh đề IN (...)
        // Ví dụ: ids = [1, 2, 3] => params = "@id0, @id1, @id2"
        const params = ids.map((id, index) => `@id${index}`).join(',');
        
        // Gán giá trị cho từng tham số để tránh SQL Injection
        ids.forEach((id, index) => request.input(`id${index}`, sql.Int, id));

        const query = `
            SELECT 
                bt.MaBienThe, bt.Gia, bt.HinhAnh, bt.SoLuongTon,
                sp.TenSP, sp.MaSP,
                ms.TenMauSac, kc.TenKichCo
            FROM SanPham_BienThe bt
            JOIN SanPham sp ON bt.MaSP = sp.MaSP
            LEFT JOIN MauSac ms ON bt.MaMauSac = ms.MaMauSac
            LEFT JOIN KichCo kc ON bt.MaKichCo = kc.MaKichCo
            WHERE bt.MaBienThe IN (${params})
        `;

        const result = await request.query(query);
        res.json(result.recordset);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 5: Lấy danh sách danh mục sản phẩm
 * 
 * Mục đích: Hiển thị menu danh mục trên trang chủ và trang tìm kiếm
 * 
 * Return: Danh sách tất cả danh mục (bao gồm cả danh mục cha và con)
 */
exports.getCategories = async (req, res) => {
    try {
        const pool = await connectDB();
        const result = await pool.request().query('SELECT * FROM DanhMuc');
        res.json(result.recordset);
    } catch (err) {
        console.error("Lỗi lấy danh mục sản phẩm:", err);
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 6 (ADMIN): Tạo sản phẩm mới
 * 
 * Quyền truy cập: Chỉ Admin
 * 
 * Mục đích: Thêm sản phẩm mới vào hệ thống
 * 
 * Body:
 * - tenSP: Tên sản phẩm (bắt buộc)
 * - moTa: Mô tả sản phẩm
 * - maDanhMuc: Mã danh mục (bắt buộc)
 * - trangThai: Trạng thái (Đang bán / Ngừng bán)
 * - bienThe: Mảng các biến thể [{ maMauSac, maKichCo, gia, soLuongTon, hinhAnh }]
 * 
 * Lưu ý: Mỗi biến thể phải là sự kết hợp duy nhất của Màu + Size (không được trùng lặp)
 * 
 * Return: { message, MaSP } - Mã sản phẩm vừa tạo
 */
exports.createProductAdmin = async (req, res) => {
    try {
        const { tenSP, moTa, maDanhMuc, trangThai, bienThe } = req.body;
        
        // Bước 1: Validation các trường bắt buộc
        if (!tenSP || !maDanhMuc) {
            return res.status(400).json({ message: 'Tên sản phẩm và danh mục là bắt buộc' });
        }

        // Bước 2: Kiểm tra trùng lặp biến thể
        // Mỗi biến thể phải là sự kết hợp duy nhất của (Màu + Size)
        // Sử dụng Set để kiểm tra trùng lặp nhanh
        if (bienThe && Array.isArray(bienThe)) {
            const variantKeys = new Set();
            for (const bt of bienThe) {
                const key = `${bt.maMauSac}-${bt.maKichCo}`;
                if (variantKeys.has(key)) {
                    return res.status(400).json({ 
                        success: false,
                        message: `Biến thể bị trùng lặp: Màu ${bt.maMauSac} - Size ${bt.maKichCo}. Mỗi biến thể phải là sự kết hợp duy nhất của Màu sắc và Kích cỡ.`
                    });
                }
                variantKeys.add(key);
            }
        }

        const pool = await connectDB();
        const transaction = pool.transaction();
        
        // Bắt đầu transaction để đảm bảo tính toàn vẹn dữ liệu
        // Nếu có lỗi xảy ra, tất cả thao tác sẽ được rollback
        await transaction.begin();
        
        try {
            // Bước 3: Tạo sản phẩm mới và lấy MaSP vừa insert
            const productResult = await transaction.request()
                .input('TenSP', sql.NVarChar, tenSP)
                .input('MoTa', sql.NVarChar, moTa || '')
                .input('MaDanhMuc', sql.Int, maDanhMuc)
                .input('TrangThai', sql.NVarChar, trangThai || 'Đang bán')
                .query(`
                    INSERT INTO SanPham (TenSP, MoTa, MaDanhMuc, TrangThai, NgayTao)
                    OUTPUT INSERTED.MaSP
                    VALUES (@TenSP, @MoTa, @MaDanhMuc, @TrangThai, GETDATE())
                `);
            
            const maSP = productResult.recordset[0].MaSP;
            
            // Bước 4: Tạo các biến thể cho sản phẩm (nếu có)
            // Mỗi biến thể là một dòng trong bảng SanPham_BienThe
            if (bienThe && Array.isArray(bienThe) && bienThe.length > 0) {
                for (const bt of bienThe) {
                    await transaction.request()
                        .input('MaSP', sql.Int, maSP)
                        .input('MaMauSac', sql.Int, bt.maMauSac)
                        .input('MaKichCo', sql.Int, bt.maKichCo)
                        .input('Gia', sql.Decimal, bt.gia)
                        .input('SoLuongTon', sql.Int, bt.soLuongTon || 0)
                        .input('HinhAnh', sql.NVarChar, bt.hinhAnh || '')
                        .query(`
                            INSERT INTO SanPham_BienThe (MaSP, MaMauSac, MaKichCo, Gia, SoLuongTon, HinhAnh)
                            VALUES (@MaSP, @MaMauSac, @MaKichCo, @Gia, @SoLuongTon, @HinhAnh)
                        `);
                }
            }
            
            await transaction.commit();
            res.status(201).json({ message: 'Tạo sản phẩm thành công', MaSP: maSP });
            
        } catch (err) {
            await transaction.rollback();
            throw err;
        }
        
    } catch (err) {
        console.error("Lỗi tạo sản phẩm:", err);
        res.status(500).json({ message: err.message });
    }
};

/**
 * API 7 (ADMIN): Lấy tất cả sản phẩm (kể cả ngừng bán)
 * 
 * Quyền truy cập: Chỉ Admin
 * 
 * Mục đích: Hiển thị danh sách sản phẩm để quản lý
 * 
 * Khác biệt với getProducts:
 * - Lấy cả sản phẩm "Ngừng bán"
 * - Hiển thị thêm thông tin thống kê (số biến thể, giá thấp/cao nhất, tồn kho)
 * 
 * Return: Danh sách sản phẩm với thông tin tổng hợp
 */
exports.getAllProductsAdmin = async (req, res) => {
    try {
        const pool = await connectDB();
        const result = await pool.request().query(`
            SELECT 
                sp.MaSP, sp.TenSP, sp.TrangThai, sp.MaDanhMuc, sp.NgayTao,
                dm.TenDanhMuc,
                COUNT(bt.MaBienThe) as SoLuongBienThe,
                MIN(bt.Gia) as GiaThapNhat,
                MAX(bt.Gia) as GiaCaoNhat,
                SUM(bt.SoLuongTon) as TongTonKho
            FROM SanPham sp
            LEFT JOIN DanhMuc dm ON sp.MaDanhMuc = dm.MaDanhMuc
            LEFT JOIN SanPham_BienThe bt ON sp.MaSP = bt.MaSP
            GROUP BY sp.MaSP, sp.TenSP, sp.TrangThai, sp.MaDanhMuc, sp.NgayTao, dm.TenDanhMuc
            ORDER BY sp.NgayTao DESC
        `);
        
        res.json({ products: result.recordset });
    } catch (err) {
        console.error("Lỗi lấy danh sách sản phẩm:", err);
        res.status(500).json({ message: err.message });
    }
};

// API: Lấy chi tiết sản phẩm cho admin (để edit)
exports.getProductDetailAdmin = async (req, res) => {
    try {
        const { id } = req.params;
        const pool = await connectDB();

        // Lấy thông tin sản phẩm
        const spQuery = await pool.request()
            .input('MaSP', sql.Int, id)
            .query(`
                SELECT sp.*, dm.TenDanhMuc 
                FROM SanPham sp 
                LEFT JOIN DanhMuc dm ON sp.MaDanhMuc = dm.MaDanhMuc
                WHERE sp.MaSP = @MaSP
            `);

        if (spQuery.recordset.length === 0) {
            return res.status(404).json({ message: 'Sản phẩm không tồn tại' });
        }

        // Lấy danh sách biến thể
        const btQuery = await pool.request()
            .input('MaSP', sql.Int, id)
            .query(`
                SELECT 
                    bt.MaBienThe,
                    bt.MaMauSac,
                    ms.TenMauSac,
                    bt.MaKichCo,
                    kc.TenKichCo,
                    bt.Gia,
                    bt.SoLuongTon,
                    bt.HinhAnh
                FROM SanPham_BienThe bt
                LEFT JOIN MauSac ms ON bt.MaMauSac = ms.MaMauSac
                LEFT JOIN KichCo kc ON bt.MaKichCo = kc.MaKichCo
                WHERE bt.MaSP = @MaSP
            `);

        res.json({
            product: spQuery.recordset[0],
            variants: btQuery.recordset
        });
    } catch (err) {
        console.error("Lỗi lấy chi tiết sản phẩm:", err);
        res.status(500).json({ message: err.message });
    }
};

// API: Cập nhật sản phẩm
exports.updateProductAdmin = async (req, res) => {
    try {
        const { id } = req.params;
        const { tenSP, moTa, maDanhMuc, trangThai, bienThe } = req.body;

        // Validation: Kiểm tra trùng lặp biến thể (Màu + Size)
        if (bienThe && Array.isArray(bienThe)) {
            const variantKeys = new Set();
            for (const bt of bienThe) {
                const key = `${bt.maMauSac}-${bt.maKichCo}`;
                if (variantKeys.has(key)) {
                    return res.status(400).json({ 
                        success: false,
                        message: `Biến thể bị trùng lặp: Màu ${bt.maMauSac} - Size ${bt.maKichCo}. Mỗi biến thể phải là sự kết hợp duy nhất của Màu sắc và Kích cỡ.`
                    });
                }
                variantKeys.add(key);
            }
        }

        const pool = await connectDB();
        const transaction = pool.transaction();
        
        await transaction.begin();
        
        try {
            // 1. Cập nhật thông tin sản phẩm
            await transaction.request()
                .input('MaSP', sql.Int, id)
                .input('TenSP', sql.NVarChar, tenSP)
                .input('MoTa', sql.NVarChar, moTa || '')
                .input('MaDanhMuc', sql.Int, maDanhMuc)
                .input('TrangThai', sql.NVarChar, trangThai || 'Đang bán')
                .query(`
                    UPDATE SanPham 
                    SET TenSP = @TenSP, 
                        MoTa = @MoTa, 
                        MaDanhMuc = @MaDanhMuc, 
                        TrangThai = @TrangThai
                    WHERE MaSP = @MaSP
                `);

            // 2. Cập nhật biến thể (nếu có)
            if (bienThe && Array.isArray(bienThe)) {
                for (const bt of bienThe) {
                    if (bt.maBienThe) {
                        // Cập nhật biến thể hiện có
                        await transaction.request()
                            .input('MaBienThe', sql.Int, bt.maBienThe)
                            .input('MaMauSac', sql.Int, bt.maMauSac)
                            .input('MaKichCo', sql.Int, bt.maKichCo)
                            .input('Gia', sql.Decimal(18, 2), bt.gia)
                            .input('SoLuongTon', sql.Int, bt.soLuongTon)
                            .input('HinhAnh', sql.VarChar, bt.hinhAnh || '')
                            .query(`
                                UPDATE SanPham_BienThe
                                SET MaMauSac = @MaMauSac,
                                    MaKichCo = @MaKichCo,
                                    Gia = @Gia,
                                    SoLuongTon = @SoLuongTon,
                                    HinhAnh = @HinhAnh
                                WHERE MaBienThe = @MaBienThe
                            `);
                    } else {
                        // Thêm biến thể mới
                        await transaction.request()
                            .input('MaSP', sql.Int, id)
                            .input('MaMauSac', sql.Int, bt.maMauSac)
                            .input('MaKichCo', sql.Int, bt.maKichCo)
                            .input('Gia', sql.Decimal(18, 2), bt.gia)
                            .input('SoLuongTon', sql.Int, bt.soLuongTon)
                            .input('HinhAnh', sql.VarChar, bt.hinhAnh || '')
                            .query(`
                                INSERT INTO SanPham_BienThe (MaSP, MaMauSac, MaKichCo, Gia, SoLuongTon, HinhAnh)
                                VALUES (@MaSP, @MaMauSac, @MaKichCo, @Gia, @SoLuongTon, @HinhAnh)
                            `);
                    }
                }
            }

            await transaction.commit();
            res.json({ success: true, message: 'Cập nhật sản phẩm thành công!' });
        } catch (err) {
            await transaction.rollback();
            throw err;
        }
    } catch (err) {
        console.error("Lỗi cập nhật sản phẩm:", err);
        res.status(500).json({ message: err.message });
    }
};

// API: Xóa sản phẩm (soft delete - chuyển trạng thái)
exports.deleteProductAdmin = async (req, res) => {
    try {
        const { id } = req.params;
        const pool = await connectDB();
        
        // Soft delete - chuyển trạng thái thành "Ngừng bán"
        await pool.request()
            .input('MaSP', sql.Int, id)
            .query(`UPDATE SanPham SET TrangThai = N'Ngừng bán' WHERE MaSP = @MaSP`);

        res.json({ success: true, message: 'Xóa sản phẩm thành công!' });
    } catch (err) {
        console.error("Lỗi xóa sản phẩm:", err);
        res.status(500).json({ message: err.message });
    }
};

// API: Xóa vĩnh viễn sản phẩm (hard delete)
exports.hardDeleteProductAdmin = async (req, res) => {
    try {
        const { id } = req.params;
        const pool = await connectDB();
        const transaction = pool.transaction();
        
        await transaction.begin();
        
        try {
            // Xóa biến thể trước
            await transaction.request()
                .input('MaSP', sql.Int, id)
                .query(`DELETE FROM SanPham_BienThe WHERE MaSP = @MaSP`);
            
            // Xóa sản phẩm
            await transaction.request()
                .input('MaSP', sql.Int, id)
                .query(`DELETE FROM SanPham WHERE MaSP = @MaSP`);
            
            await transaction.commit();
            res.json({ success: true, message: 'Xóa vĩnh viễn sản phẩm thành công!' });
        } catch (err) {
            await transaction.rollback();
            throw err;
        }
    } catch (err) {
        console.error("Lỗi xóa vĩnh viễn sản phẩm:", err);
        res.status(500).json({ message: err.message });
    }
};
