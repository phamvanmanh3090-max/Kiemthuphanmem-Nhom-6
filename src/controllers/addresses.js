const {
  getDatabase,
  runInTransaction
} = require('../db/database');
const {
  badRequest,
  forbidden,
  notFound
} = require('../utils/errors');
const {
  isValidPhone,
  parsePositiveInt
} = require('../utils/validators');
const {
  authenticate,
  requireRole
} = require('../middleware/auth');
function validateAddressInput(body) {
  const {
    recipient,
    phone,
    address_line,
    province,
    ward,
    is_default
  } = body || {};
  if (!recipient || typeof recipient !== 'string' || recipient.trim().length < 2) {
    throw badRequest('Tên người nhận phải có ít nhất 2 ký tự');
  }
  if (!isValidPhone(phone)) {
    throw badRequest('Số điện thoại người nhận không hợp lệ');
  }
  if (!address_line || typeof address_line !== 'string' || address_line.trim().length < 5) {
    throw badRequest('Địa chỉ chi tiết phải có ít nhất 5 ký tự');
  }
  if (!province || typeof province !== 'string' || province.trim().length < 2) {
    throw badRequest('Vui lòng nhập Tỉnh/Thành phố');
  }
  if (!ward || typeof ward !== 'string' || ward.trim().length < 2) {
    throw badRequest('Vui lòng nhập Phường/Xã/Quận/Huyện');
  }
  return {
    recipient: recipient.trim(),
    phone: phone.replace(/\s+/g, ''),
    address_line: address_line.trim(),
    province: province.trim(),
    ward: ward.trim(),
    is_default: is_default ? 1 : 0
  };
}

// GET /api/addresses
function getRoot(req, res, next) {
  try {
    const db = getDatabase();
    const addresses = db.prepare('SELECT id, customer_id, recipient, phone, address_line, province, ward, is_default, created_at FROM addresses WHERE customer_id = ? ORDER BY is_default DESC, id DESC').all(req.customer.id);
    res.status(200).json({
      addresses
    });
  } catch (err) {
    next(err);
  }
}
// POST /api/addresses
function postRoot(req, res, next) {
  try {
    const data = validateAddressInput(req.body);
    const db = getDatabase();
    const address = runInTransaction(db, () => {
      const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM addresses WHERE customer_id = ?').get(req.customer.id).cnt;
      const shouldBeDefault = data.is_default || existingCount === 0 ? 1 : 0;
      if (shouldBeDefault) {
        db.prepare('UPDATE addresses SET is_default = 0 WHERE customer_id = ?').run(req.customer.id);
      }
      const result = db.prepare('INSERT INTO addresses (customer_id, recipient, phone, address_line, province, ward, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)').run(req.customer.id, data.recipient, data.phone, data.address_line, data.province, data.ward, shouldBeDefault);
      return db.prepare('SELECT * FROM addresses WHERE id = ?').get(Number(result.lastInsertRowid));
    });
    res.status(201).json({
      message: 'Thêm địa chỉ thành công',
      address
    });
  } catch (err) {
    next(err);
  }
}
// PUT /api/addresses/:id
function putById(req, res, next) {
  try {
    const addressId = parsePositiveInt(req.params.id, 'Mã địa chỉ');
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM addresses WHERE id = ?').get(addressId);
    if (!existing) {
      throw notFound('Không tìm thấy địa chỉ');
    }
    if (existing.customer_id !== req.customer.id) {
      throw forbidden('Bạn không có quyền chỉnh sửa địa chỉ này');
    }
    const data = validateAddressInput(req.body);
    const updated = runInTransaction(db, () => {
      if (data.is_default) {
        db.prepare('UPDATE addresses SET is_default = 0 WHERE customer_id = ?').run(req.customer.id);
      }
      db.prepare('UPDATE addresses SET recipient = ?, phone = ?, address_line = ?, province = ?, ward = ?, is_default = ? WHERE id = ?').run(data.recipient, data.phone, data.address_line, data.province, data.ward, data.is_default, addressId);
      return db.prepare('SELECT * FROM addresses WHERE id = ?').get(addressId);
    });
    res.status(200).json({
      message: 'Cập nhật địa chỉ thành công',
      address: updated
    });
  } catch (err) {
    next(err);
  }
}
// DELETE /api/addresses/:id
function deleteById(req, res, next) {
  try {
    const addressId = parsePositiveInt(req.params.id, 'Mã địa chỉ');
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM addresses WHERE id = ?').get(addressId);
    if (!existing) {
      throw notFound('Không tìm thấy địa chỉ');
    }
    if (existing.customer_id !== req.customer.id) {
      throw forbidden('Bạn không có quyền xóa địa chỉ này');
    }
    db.prepare('DELETE FROM addresses WHERE id = ?').run(addressId);
    res.status(200).json({
      message: 'Đã xóa địa chỉ'
    });
  } catch (err) {
    next(err);
  }
}
module.exports = {
  getRoot,
  postRoot,
  putById,
  deleteById
};
