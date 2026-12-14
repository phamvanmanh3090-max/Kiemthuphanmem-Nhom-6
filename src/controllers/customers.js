const {
  getDatabase
} = require('../db/database');
const {
  hashPassword,
  verifyPassword
} = require('../utils/auth');
const {
  badRequest,
  unauthorized
} = require('../utils/errors');
const {
  isStrongPassword,
  isValidPhone
} = require('../utils/validators');
const {
  authenticate,
  requireRole,
  logAudit
} = require('../middleware/auth');

// GET /api/customers/profile
function getProfile(req, res) {
  res.status(200).json({
    user: req.user,
    customer: req.customer
  });
}
// PUT /api/customers/profile
function putProfile(req, res, next) {
  try {
    const {
      full_name,
      phone
    } = req.body || {};
    if (!full_name || typeof full_name !== 'string' || full_name.trim().length < 2) {
      throw badRequest('Họ tên phải có ít nhất 2 ký tự');
    }
    if (!isValidPhone(phone)) {
      throw badRequest('Số điện thoại không hợp lệ');
    }
    const db = getDatabase();
    db.prepare('UPDATE customers SET full_name = ?, phone = ? WHERE id = ?').run(full_name.trim(), phone.replace(/\s+/g, ''), req.customer.id);
    const updated = db.prepare('SELECT id, user_id, full_name, phone, created_at FROM customers WHERE id = ?').get(req.customer.id);
    logAudit(db, req.user.id, 'UPDATE_PROFILE');
    res.status(200).json({
      message: 'Cập nhật hồ sơ thành công',
      user: req.user,
      customer: updated
    });
  } catch (err) {
    next(err);
  }
}
// PUT /api/customers/change-password
function putChangePassword(req, res, next) {
  try {
    const {
      current_password,
      new_password
    } = req.body || {};
    if (!current_password || typeof current_password !== 'string') {
      throw badRequest('Vui lòng nhập mật khẩu hiện tại');
    }
    if (!isStrongPassword(new_password)) {
      throw badRequest('Mật khẩu mới phải có ít nhất 6 ký tự, gồm cả chữ cái và chữ số');
    }
    if (current_password === new_password) {
      throw badRequest('Mật khẩu mới không được trùng mật khẩu hiện tại');
    }
    const db = getDatabase();
    const userRow = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!userRow || !verifyPassword(current_password, userRow.password_hash)) {
      throw unauthorized('Mật khẩu hiện tại không chính xác');
    }
    const newHash = hashPassword(new_password);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user.id);
    logAudit(db, req.user.id, 'CHANGE_PASSWORD');
    res.status(200).json({
      message: 'Đổi mật khẩu thành công'
    });
  } catch (err) {
    next(err);
  }
}
module.exports = {
  getProfile,
  putProfile,
  putChangePassword
};
