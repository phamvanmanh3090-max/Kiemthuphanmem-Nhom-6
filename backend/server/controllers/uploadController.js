/**
 * UPLOAD CONTROLLER - Xử lý TẢI ẢNH LÊN
 * 
 * File này quản lý chức năng upload ảnh sản phẩm (Admin only)
 * Sử dụng thư viện: Multer
 * 
 * Đường dẫn lưu ảnh: frontend/client/asset/
 * Đường dẫn truy cập: http://localhost:5000/asset/[filename]
 */

const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Tạo thư mục lưu ảnh nếu chưa tồn tại
// frontend/client/asset/ - Nơi lưu ảnh sản phẩm để hiển thị trên web
const uploadsDir = path.join(__dirname, '../../../frontend/client/asset');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// ===== CẤU HÌNH MULTER =====
// Multer: Thư viện xử lý multipart/form-data (upload file)

// Cấu hình nơi lưu file và tên file
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        // Lưu vào thư mục asset
        cb(null, uploadsDir);
    },
    filename: function (req, file, cb) {
        // Tạo tên file duy nhất để tránh trùng lặp
        // Format: fieldname-timestamp-randomnumber.ext
        // VD: image-1703456789123-987654321.jpg
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, file.fieldname + '-' + uniqueSuffix + ext);
    }
});

// Bộ lọc file: Chỉ chấp nhận file ảnh
const fileFilter = (req, file, cb) => {
    // Chỉ accept file ảnh
    if (file.mimetype.startsWith('image/')) {
        cb(null, true);
    } else {
        cb(new Error('Chỉ chấp nhận file ảnh!'), false);
    }
};

// Tạo instance multer với cấu hình
const upload = multer({ 
    storage: storage,           // Nơi lưu và tên file
    fileFilter: fileFilter,     // Chỉ chấp nhận ảnh
    limits: {
        fileSize: 5 * 1024 * 1024  // Giới hạn 5MB mỗi file
    }
});

/**
 * Middleware xử lý lỗi của Multer
 * 
 * Các lỗi thường gặp:
 * - LIMIT_FILE_SIZE: File quá lớn (>5MB)
 * - LIMIT_FILE_COUNT: Quá nhiều file (>10 ảnh)
 */
const handleMulterError = (err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ success: false, message: 'File quá lớn! Tối đa 5MB' });
        }
        if (err.code === 'LIMIT_FILE_COUNT') {
            return res.status(400).json({ success: false, message: 'Quá nhiều file! Tối đa 10 ảnh' });
        }
        return res.status(400).json({ success: false, message: err.message });
    }
    if (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
    next();
};

// API upload nhiều ảnh
exports.uploadMultipleImages = [
    upload.array('images', 10),
    handleMulterError,
    (req, res) => {
        try {
            if (!req.files || req.files.length === 0) {
                return res.status(400).json({ success: false, message: 'Không có file được upload!' });
            }
            
            // Trả về array các đường dẫn (relative to frontend)
            const imagePaths = req.files.map(file => `/asset/${file.filename}`);
            
            res.json({ 
                success: true, 
                message: 'Upload thành công!',
                imagePaths: imagePaths,
                count: req.files.length
            });
        } catch (error) {
            console.error('Upload error:', error);
            res.status(500).json({ success: false, message: error.message });
        }
    }
];

// API upload ảnh đơn (giữ lại để backward compatible)
exports.uploadImage = [
    upload.single('image'),
    handleMulterError,
    (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({ success: false, message: 'Không có file được upload!' });
            }
            
            const relativePath = `/asset/${req.file.filename}`;
            
            res.json({ 
                success: true, 
                message: 'Upload thành công!',
                imagePath: relativePath,
                filename: req.file.filename
            });
        } catch (error) {
            console.error('Upload error:', error);
            res.status(500).json({ success: false, message: error.message });
        }
    }
];
