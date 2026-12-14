const {
  getDatabase
} = require('../db/database');
const {
  badRequest,
  notFound
} = require('../utils/errors');
const {
  authenticate,
  requireRole
} = require('../middleware/auth');
function evaluatePromotion(db, code, subtotal) {
  if (!code || typeof code !== 'string' || !code.trim()) {
    throw badRequest('Vui lòng nhập mã giảm giá');
  }
  const promo = db.prepare("SELECT * FROM promotions WHERE code = ? AND status = 'ACTIVE'").get(code.trim().toUpperCase());
  if (!promo) {
    throw notFound('Mã giảm giá không tồn tại hoặc đã ngừng áp dụng');
  }
  const nowIso = new Date().toISOString();
  if (promo.starts_at > nowIso) {
    throw badRequest('Mã giảm giá chưa đến thời gian áp dụng');
  }
  if (promo.ends_at < nowIso) {
    throw badRequest('Mã giảm giá đã hết hạn');
  }
  if (promo.used_count >= promo.usage_limit) {
    throw badRequest('Mã giảm giá đã hết lượt sử dụng');
  }
  if (subtotal < promo.min_order_amount) {
    throw badRequest(`Đơn hàng tối thiểu ${promo.min_order_amount.toLocaleString('vi-VN')}đ để áp dụng mã ${promo.code}`);
  }
  let discount = 0;
  if (promo.discount_type === 'PERCENT') {
    discount = Math.floor(subtotal * promo.discount_value / 100);
    if (promo.max_discount && promo.max_discount > 0) {
      discount = Math.min(discount, promo.max_discount);
    }
  } else {
    discount = promo.discount_value;
  }

  // BR-12: Giảm giá không làm tổng tiền âm
  discount = Math.max(0, Math.min(discount, subtotal));
  return {
    promo,
    discount
  };
}

// POST /api/promotions/validate (Customer)
function postValidate(req, res, next) {
  try {
    const db = getDatabase();
    const {
      code,
      subtotal: bodySubtotal
    } = req.body || {};
    let subtotal = bodySubtotal !== undefined ? Number(bodySubtotal) : null;
    if (subtotal === null || Number.isNaN(subtotal)) {
      const cartRow = db.prepare(`SELECT COALESCE(SUM(pv.price * ci.quantity), 0) AS subtotal
           FROM carts c
           JOIN cart_items ci ON ci.cart_id = c.id
           JOIN product_variants pv ON pv.id = ci.variant_id
           WHERE c.customer_id = ?`).get(req.customer.id);
      subtotal = cartRow ? cartRow.subtotal : 0;
    }
    if (subtotal <= 0) {
      throw badRequest('Giỏ hàng trống hoặc giá trị đơn hàng bằng 0');
    }
    const {
      promo,
      discount
    } = evaluatePromotion(db, code, subtotal);
    const shippingFee = subtotal >= 500000 ? 0 : 30000;
    const total = Math.max(0, subtotal - discount) + shippingFee;
    res.status(200).json({
      valid: true,
      promotion: {
        id: promo.id,
        code: promo.code,
        discount_type: promo.discount_type,
        discount_value: promo.discount_value,
        max_discount: promo.max_discount,
        min_order_amount: promo.min_order_amount
      },
      subtotal,
      discount,
      shipping_fee: shippingFee,
      total
    });
  } catch (err) {
    next(err);
  }
}
module.exports = {
  postValidate,
  evaluatePromotion: evaluatePromotion
};
