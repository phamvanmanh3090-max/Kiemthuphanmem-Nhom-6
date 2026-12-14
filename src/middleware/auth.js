const { getDatabase } = require('../db/database');
const { verifyJwt } = require('../utils/auth');
const { unauthorized, forbidden } = require('../utils/errors');

// Simple in-memory login rate limiter per key (IP + email)
const loginAttempts = new Map();
const MAX_FAILED_ATTEMPTS = 15;
const WINDOW_MS = 5 * 60 * 1000;

function checkLoginRateLimit(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry) return;
  if (now - entry.firstAttemptAt > WINDOW_MS) {
    loginAttempts.delete(key);
    return;
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    const err = unauthorized('Quá nhiều lần đăng nhập thất bại. Vui lòng thử lại sau ít phút.', 'RATE_LIMITED');
    err.statusCode = 429;
    throw err;
  }
}

function recordFailedLogin(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now - entry.firstAttemptAt > WINDOW_MS) {
    loginAttempts.set(key, { count: 1, firstAttemptAt: now });
  } else {
    entry.count += 1;
  }
}

function clearLoginAttempts(key) {
  loginAttempts.delete(key);
}

function logAudit(db, userId, action, details = '') {
  try {
    db.prepare('INSERT INTO audit_logs (user_id, action, details) VALUES (?, ?, ?)').run(
      userId ?? null,
      action,
      typeof details === 'string' ? details : JSON.stringify(details)
    );
  } catch (_) {
    // Audit logging should not break primary operation
  }
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function authenticate(req, _res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      throw unauthorized('Thiếu token xác thực');
    }
    const payload = verifyJwt(token);
    if (!payload || !payload.sub) {
      throw unauthorized('Token không hợp lệ hoặc đã hết hạn');
    }

    const db = getDatabase();
    if (payload.jti) {
      const revoked = db.prepare('SELECT jti FROM revoked_tokens WHERE jti = ?').get(payload.jti);
      if (revoked) {
        throw unauthorized('Phiên đăng nhập đã kết thúc');
      }
    }

    const user = db.prepare('SELECT id, email, role, created_at FROM users WHERE id = ?').get(payload.sub);
    if (!user) {
      throw unauthorized('Tài khoản không tồn tại');
    }

    const customer = db
      .prepare('SELECT id, user_id, full_name, phone, created_at FROM customers WHERE user_id = ?')
      .get(user.id);

    req.user = user;
    req.customer = customer || null;
    req.tokenPayload = payload;
    next();
  } catch (err) {
    next(err);
  }
}

function optionalAuth(req, _res, next) {
  try {
    const token = extractToken(req);
    if (!token) return next();
    const payload = verifyJwt(token);
    if (!payload || !payload.sub) return next();
    const db = getDatabase();
    if (payload.jti) {
      const revoked = db.prepare('SELECT jti FROM revoked_tokens WHERE jti = ?').get(payload.jti);
      if (revoked) return next();
    }
    const user = db.prepare('SELECT id, email, role, created_at FROM users WHERE id = ?').get(payload.sub);
    if (user) {
      req.user = user;
      req.customer = db
        .prepare('SELECT id, user_id, full_name, phone, created_at FROM customers WHERE user_id = ?')
        .get(user.id) || null;
      req.tokenPayload = payload;
    }
    next();
  } catch (_) {
    next();
  }
}

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(unauthorized('Vui lòng đăng nhập'));
    }
    if (!roles.includes(req.user.role)) {
      return next(forbidden('Bạn không có quyền truy cập tài nguyên này'));
    }
    if (roles.includes('CUSTOMER') && req.user.role === 'CUSTOMER' && !req.customer) {
      return next(forbidden('Hồ sơ khách hàng không hợp lệ'));
    }
    next();
  };
}

module.exports = {
  authenticate,
  optionalAuth,
  requireRole,
  checkLoginRateLimit,
  recordFailedLogin,
  clearLoginAttempts,
  logAudit,
};
