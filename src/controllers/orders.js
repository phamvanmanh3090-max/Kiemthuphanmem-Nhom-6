const crypto = require('node:crypto');
const {
  getDatabase,
  runInTransaction
} = require('../db/database');
const {
  badRequest,
  forbidden,
  notFound,
  conflict
} = require('../utils/errors');
const {
  parsePositiveInt
} = require('../utils/validators');
const {
  authenticate,
  requireRole,
  logAudit
} = require('../middleware/auth');
const {
  evaluatePromotion
} = require('./promotions');
function formatOrder(db, orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return null;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC').all(orderId);
  const payment = db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1').get(orderId);
  const customer = db.prepare(`SELECT c.id, c.full_name, c.phone, u.email
       FROM customers c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = ?`).get(order.customer_id);
  let addressSnapshot = null;
  try {
    addressSnapshot = JSON.parse(order.address_snapshot);
  } catch (_) {
    addressSnapshot = {
      raw: order.address_snapshot
    };
  }
  return {
    ...order,
    address: addressSnapshot,
    items,
    payment: payment || null,
    customer: customer || null
  };
}
function restoreOrderStock(db, orderId) {
  const items = db.prepare('SELECT variant_id, quantity FROM order_items WHERE order_id = ?').all(orderId);
  const restoreStmt = db.prepare('UPDATE product_variants SET stock_quantity = stock_quantity + ? WHERE id = ?');
  for (const item of items) {
    restoreStmt.run(item.quantity, item.variant_id);
  }
}
function generateOrderCode() {
  const now = new Date();
  const y = String(now.getFullYear()).slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `AM${y}${m}${d}-${rand}`;
}

// POST /api/orders (Customer)
function postRoot(req, res, next) {
  try {
    const {
      address_id,
      payment_method = 'COD',
      promotion_code,
      note = ''
    } = req.body || {};
    if (!address_id) {
      throw badRequest('Vui lòng chọn địa chỉ giao hàng');
    }
    const addressId = parsePositiveInt(address_id, 'Mã địa chỉ');
    if (String(payment_method).toUpperCase() !== 'COD') {
      throw badRequest('Phiên bản hiện tại chỉ hỗ trợ thanh toán COD khi nhận hàng');
    }
    const db = getDatabase();
    const createdOrder = runInTransaction(db, () => {
      const address = db.prepare('SELECT * FROM addresses WHERE id = ?').get(addressId);
      if (!address) {
        throw badRequest('Địa chỉ giao hàng không tồn tại');
      }
      if (address.customer_id !== req.customer.id) {
        throw forbidden('Bạn không có quyền sử dụng địa chỉ này');
      }
      const cart = db.prepare('SELECT id FROM carts WHERE customer_id = ?').get(req.customer.id);
      if (!cart) {
        throw badRequest('Giỏ hàng của bạn đang trống');
      }
      const cartItems = db.prepare(`SELECT ci.id AS cart_item_id, ci.variant_id, ci.quantity,
                  pv.sku, pv.size, pv.color, pv.price, pv.stock_quantity, pv.status AS variant_status,
                  p.id AS product_id, p.name AS product_name, p.status AS product_status,
                  c.status AS category_status
           FROM cart_items ci
           JOIN product_variants pv ON pv.id = ci.variant_id
           JOIN products p ON p.id = pv.product_id
           JOIN categories c ON c.id = p.category_id
           WHERE ci.cart_id = ?
           ORDER BY ci.id ASC`).all(cart.id);
      if (cartItems.length === 0) {
        throw badRequest('Giỏ hàng đang trống, không thể đặt hàng');
      }

      // Verify & deduct stock atomically (BR-04, NFR-03)
      const deductStmt = db.prepare('UPDATE product_variants SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?');
      let subtotal = 0;
      for (const item of cartItems) {
        if (item.variant_status !== 'ACTIVE' || item.product_status !== 'ACTIVE' || item.category_status !== 'ACTIVE') {
          throw conflict(`Sản phẩm ${item.product_name} (${item.size}/${item.color}) đã ngừng kinh doanh`);
        }
        if (item.quantity <= 0) {
          throw badRequest('Số lượng đặt hàng phải lớn hơn 0');
        }
        const deductRes = deductStmt.run(item.quantity, item.variant_id, item.quantity);
        if (deductRes.changes === 0) {
          throw conflict(`Sản phẩm ${item.product_name} (${item.size}/${item.color}) không đủ tồn kho`);
        }
        subtotal += item.price * item.quantity;
      }
      let discount = 0;
      let appliedCode = null;
      if (promotion_code && String(promotion_code).trim()) {
        const {
          promo,
          discount: promoDiscount
        } = evaluatePromotion(db, String(promotion_code), subtotal);
        const promoRes = db.prepare('UPDATE promotions SET used_count = used_count + 1 WHERE id = ? AND used_count < usage_limit').run(promo.id);
        if (promoRes.changes === 0) {
          throw conflict('Mã giảm giá đã hết lượt sử dụng');
        }
        discount = promoDiscount;
        appliedCode = promo.code;
      }
      const shippingFee = subtotal >= 500000 ? 0 : 30000;
      const total = Math.max(0, subtotal - discount) + shippingFee;
      const orderCode = generateOrderCode();
      const addressSnapshot = JSON.stringify({
        recipient: address.recipient,
        phone: address.phone,
        address_line: address.address_line,
        ward: address.ward,
        province: address.province
      });
      const orderRes = db.prepare(`INSERT INTO orders
           (order_code, customer_id, address_snapshot, subtotal, discount, shipping_fee, total, promotion_code, note, status, stock_restored)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0)`).run(orderCode, req.customer.id, addressSnapshot, subtotal, discount, shippingFee, total, appliedCode, String(note || '').trim());
      const orderId = Number(orderRes.lastInsertRowid);
      const insertItemStmt = db.prepare(`INSERT INTO order_items
         (order_id, variant_id, product_id, product_name, size, color, sku, unit_price, quantity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const item of cartItems) {
        insertItemStmt.run(orderId, item.variant_id, item.product_id, item.product_name, item.size, item.color, item.sku, item.price, item.quantity);
      }

      // BR-10: COD starts UNPAID
      db.prepare("INSERT INTO payments (order_id, method, status, amount) VALUES (?, 'COD', 'UNPAID', ?)").run(orderId, total);
      db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.id);
      db.prepare('INSERT INTO notifications (customer_id, order_id, title, message) VALUES (?, ?, ?, ?)').run(req.customer.id, orderId, 'Đặt hàng thành công', `Đơn hàng ${orderCode} đã được tạo và đang chờ xác nhận.`);
      logAudit(db, req.user.id, 'CREATE_ORDER', {
        orderId,
        orderCode,
        total
      });
      return formatOrder(db, orderId);
    });
    res.status(201).json({
      message: 'Đặt hàng thành công',
      order: createdOrder
    });
  } catch (err) {
    next(err);
  }
}
// GET /api/orders/my (Customer)
function getMy(req, res, next) {
  try {
    const db = getDatabase();
    const {
      status
    } = req.query;
    let rows;
    if (status) {
      rows = db.prepare('SELECT id FROM orders WHERE customer_id = ? AND status = ? ORDER BY created_at DESC, id DESC').all(req.customer.id, String(status).toUpperCase());
    } else {
      rows = db.prepare('SELECT id FROM orders WHERE customer_id = ? ORDER BY created_at DESC, id DESC').all(req.customer.id);
    }
    const orders = rows.map(r => formatOrder(db, r.id));
    res.status(200).json({
      orders
    });
  } catch (err) {
    next(err);
  }
}
// GET /api/orders/:id (Customer/Admin)
function getById(req, res, next) {
  try {
    const orderId = parsePositiveInt(req.params.id, 'Mã đơn hàng');
    const db = getDatabase();
    const order = formatOrder(db, orderId);
    if (!order) {
      throw notFound('Không tìm thấy đơn hàng');
    }
    if (req.user.role === 'CUSTOMER' && order.customer_id !== req.customer.id) {
      throw forbidden('Bạn không có quyền xem đơn hàng này');
    }
    res.status(200).json({
      order
    });
  } catch (err) {
    next(err);
  }
}
// PATCH /api/orders/:id/cancel (Customer)
function patchByIdCancel(req, res, next) {
  try {
    const orderId = parsePositiveInt(req.params.id, 'Mã đơn hàng');
    const db = getDatabase();
    const updatedOrder = runInTransaction(db, () => {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      if (!order) {
        throw notFound('Không tìm thấy đơn hàng');
      }
      if (order.customer_id !== req.customer.id) {
        throw forbidden('Bạn không có quyền hủy đơn hàng này');
      }
      if (order.status === 'CANCELLED') {
        throw conflict('Đơn hàng đã được hủy trước đó');
      }
      if (!['PENDING', 'CONFIRMED'].includes(order.status)) {
        throw conflict('Chỉ có thể hủy đơn ở trạng thái Chờ xác nhận hoặc Đã xác nhận. Các trường hợp khác vui lòng liên hệ cửa hàng.');
      }

      // BR-11: Restore reserved stock once
      if (order.stock_restored === 0) {
        restoreOrderStock(db, order.id);
      }
      db.prepare("UPDATE orders SET status = 'CANCELLED', stock_restored = 1, updated_at = datetime('now') WHERE id = ?").run(order.id);
      db.prepare('INSERT INTO notifications (customer_id, order_id, title, message) VALUES (?, ?, ?, ?)').run(req.customer.id, order.id, 'Đơn hàng đã hủy', `Đơn hàng ${order.order_code} đã được hủy theo yêu cầu của bạn.`);
      logAudit(db, req.user.id, 'CANCEL_ORDER', {
        orderId: order.id,
        orderCode: order.order_code
      });
      return formatOrder(db, order.id);
    });
    res.status(200).json({
      message: 'Hủy đơn hàng thành công',
      order: updatedOrder
    });
  } catch (err) {
    next(err);
  }
}
module.exports = {
  postRoot,
  getMy,
  getById,
  patchByIdCancel,
  formatOrder: formatOrder,
  restoreOrderStock: restoreOrderStock
};
