const {
  getDatabase,
  runInTransaction
} = require('../db/database');
const {
  hashPassword,
  verifyPassword,
  signJwt
} = require('../utils/auth');
const {
  badRequest,
  unauthorized,
  conflict
} = require('../utils/errors');
const {
  isValidEmail,
  isStrongPassword,
  isValidPhone
} = require('../utils/validators');
const {
  authenticate,
  checkLoginRateLimit,
  recordFailedLogin,
  clearLoginAttempts,
  logAudit
} = require('../middleware/auth');

// POST /api/auth/register (Public)
function postRegister(req, res, next) {
  try {
    const {
      full_name,
      email,
      phone,
      password
    } = req.body || {};
    if (!full_name || typeof full_name !== 'string' || full_name.trim().length < 2) {
      throw badRequest('Họ tên phải có ít nhất 2 ký tự');
    }
    if (!isValidEmail(email)) {
      throw badRequest('Email không đúng định dạng');
    }
    if (!isValidPhone(phone)) {
      throw badRequest('Số điện thoại không hợp lệ (vd: 0901234567)');
    }
    if (!isStrongPassword(password)) {
      throw badRequest('Mật khẩu phải có ít nhất 6 ký tự, bao gồm cả chữ cái và chữ số');
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.replace(/\s+/g, '');
    const cleanName = full_name.trim();
    const db = getDatabase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      throw conflict('Email đã được sử dụng');
    }
    const passwordHash = hashPassword(password);
    const created = runInTransaction(db, () => {
      const userRes = db.prepare("INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'CUSTOMER')").run(cleanEmail, passwordHash);
      const userId = Number(userRes.lastInsertRowid);
      const custRes = db.prepare('INSERT INTO customers (user_id, full_name, phone) VALUES (?, ?, ?)').run(userId, cleanName, cleanPhone);
      const customerId = Number(custRes.lastInsertRowid);
      db.prepare('INSERT INTO carts (customer_id) VALUES (?)').run(customerId);
      const user = db.prepare('SELECT id, email, role, created_at FROM users WHERE id = ?').get(userId);
      const customer = db.prepare('SELECT id, user_id, full_name, phone, created_at FROM customers WHERE id = ?').get(customerId);
      logAudit(db, userId, 'REGISTER', {
        email: cleanEmail
      });
      return {
        user,
        customer
      };
    });
    const token = signJwt({
      sub: created.user.id,
      role: created.user.role
    });
    res.status(201).json({
      message: 'Đăng ký tài khoản thành công',
      token,
      user: created.user,
      customer: created.customer
    });
  } catch (err) {
    next(err);
  }
}
// POST /api/auth/login (Public)
function postLogin(req, res, next) {
  try {
    const {
      email,
      password
    } = req.body || {};
    if (!isValidEmail(email) || !password || typeof password !== 'string') {
      throw badRequest('Vui lòng nhập email và mật khẩu hợp lệ');
    }
    const cleanEmail = email.trim().toLowerCase();
    const rateKey = `${req.ip || 'unknown'}:${cleanEmail}`;
    checkLoginRateLimit(rateKey);
    const db = getDatabase();
    const userRow = db.prepare('SELECT id, email, password_hash, role, created_at FROM users WHERE email = ?').get(cleanEmail);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      recordFailedLogin(rateKey);
      throw unauthorized('Email hoặc mật khẩu không chính xác');
    }
    clearLoginAttempts(rateKey);
    const customer = db.prepare('SELECT id, user_id, full_name, phone, created_at FROM customers WHERE user_id = ?').get(userRow.id);
    const user = {
      id: userRow.id,
      email: userRow.email,
      role: userRow.role,
      created_at: userRow.created_at
    };
    const token = signJwt({
      sub: user.id,
      role: user.role
    });
    logAudit(db, user.id, 'LOGIN', {
      role: user.role
    });
    res.status(200).json({
      message: 'Đăng nhập thành công',
      token,
      user,
      customer: customer || null
    });
  } catch (err) {
    next(err);
  }
}
// POST /api/auth/logout (Customer/Admin)
function postLogout(req, res, next) {
  try {
    const db = getDatabase();
    if (req.tokenPayload && req.tokenPayload.jti) {
      db.prepare('INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)').run(req.tokenPayload.jti, req.tokenPayload.exp || Math.floor(Date.now() / 1000) + 3600);
    }
    logAudit(db, req.user.id, 'LOGOUT');
    res.status(200).json({
      message: 'Đăng xuất thành công'
    });
  } catch (err) {
    next(err);
  }
}
// GET /api/auth/me (Customer/Admin)
function getMe(req, res) {
  res.status(200).json({
    user: req.user,
    customer: req.customer
  });
}
module.exports = {
  postRegister,
  postLogin,
  postLogout,
  getMe
};
