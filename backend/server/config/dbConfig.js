/**
 * ==============================================================
 * DATABASE CONFIG - Cấu hình kết nối SQL Server
 * ==============================================================
 * Chức năng:
 * - Kết nối đến SQL Server Express (AnhMenDB)
 * - Sử dụng Connection Pooling (tái sử dụng kết nối)
 * - Hỗ trợ tiếng Việt với charset UTF-8
 * 
 * Thông tin kết nối:
 * - Server: localhost (hoặc IP từ .env)
 * - Database: AnhMenDB
 * - Authentication: SQL Server Authentication (user/password)
 * - Charset: UTF-8 (Vietnamese_CI_AS collation)
 * 
 * Environment Variables (.env):
 * - DB_USER: Tên đăng nhập (mặc định: sa)
 * - DB_PASS: Mật khẩu SQL Server
 * - DB_SERVER: Địa chỉ server (localhost hoặc 127.0.0.1)
 * - DB_NAME: Tên database (AnhMenDB)
 */
const sql = require('mssql');
require('dotenv').config();

// Cấu hình kết nối SQL Server
const config = {
    user: process.env.DB_USER,          // Username (thường là 'sa')
    password: process.env.DB_PASS,      // Password của SQL Server
    server: process.env.DB_SERVER,      // localhost hoặc IP server
    database: process.env.DB_NAME,      // Tên database (AnhMenDB)
    options: {
        encrypt: false,                 // true nếu dùng Azure, false nếu local
        trustServerCertificate: true,   // Dev local thì để true
        enableArithAbort: true          // Tránh lỗi arithmetic operations
    },
    // Thêm charset UTF-8 để hỗ trợ tiếng Việt
    // Database sử dụng collation Vietnamese_CI_AS
    charset: 'utf8'
};

// Connection Pool: Tái sử dụng kết nối thay vì tạo mới mỗi lần
let pool = null;

/**
 * Hàm kết nối Database
 * @returns {Promise<Pool>} SQL Server Connection Pool
 * 
 * Lợi ích của Connection Pool:
 * - Tăng hiệu suất: Không cần tạo kết nối mới mỗi lần query
 * - Tiết kiệm tài nguyên: Giới hạn số kết nối đồng thời
 * - Tự động quản lý: Pool tự động đóng/mở kết nối khi cần
 * 
 * Cách sử dụng:
 * const pool = await connectDB();
 * const result = await pool.request().query('SELECT * FROM ...');
 */
const connectDB = async () => {
    try {
        // Kiểm tra xem đã có pool chưa, nếu chưa thì tạo mới
        if (!pool) {
            pool = await sql.connect(config);
            console.log("✅ Database connected successfully!");
        }
        return pool;
    } catch (err) {
        console.log("❌ Database connection failed:", err);
        // Re-throw error để calling functions biết kết nối thất bại
        throw err;
    }
};

// Export để các file khác import và sử dụng
module.exports = { connectDB, sql };