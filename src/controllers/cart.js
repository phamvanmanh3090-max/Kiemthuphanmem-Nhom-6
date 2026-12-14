const {
  getDatabase
} = require('../db/database');
const {
  badRequest,
  notFound,
  conflict
} = require('../utils/errors');
const {
  parsePositiveInt
} = require('../utils/validators');
const {
  authenticate,
  requireRole
} = require('../middleware/auth');
function getOrCreateCart(db, customerId) {
  let cart = db.prepare('SELECT id, customer_id, updated_at FROM carts WHERE customer_id = ?').get(customerId);
  if (!cart) {
    const res = db.prepare('INSERT INTO carts (customer_id) VALUES (?)').run(customerId);
    cart = db.prepare('SELECT id, customer_id, updated_at FROM carts WHERE id = ?').get(Number(res.lastInsertRowid));
  }
  return cart;
}
function buildCartResponse(db, cartId) {
  const rows = db.prepare(`SELECT ci.id, ci.variant_id, ci.quantity,
              pv.sku, pv.size, pv.color, pv.price AS unit_price, pv.stock_quantity, pv.status AS variant_status,
              p.id AS product_id, p.name AS product_name, p.slug AS product_slug, p.status AS product_status,
              c.status AS category_status,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1) AS thumbnail
       FROM cart_items ci
       JOIN product_variants pv ON pv.id = ci.variant_id
       JOIN products p ON p.id = pv.product_id
       JOIN categories c ON c.id = p.category_id
       WHERE ci.cart_id = ?
       ORDER BY ci.id DESC`).all(cartId);
  const items = rows.map(row => {
    const available = row.variant_status === 'ACTIVE' && row.product_status === 'ACTIVE' && row.category_status === 'ACTIVE' && row.stock_quantity > 0;
    return {
      ...row,
      line_total: row.unit_price * row.quantity,
      is_available: available,
      exceeds_stock: row.quantity > row.stock_quantity
    };
  });
  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
  const total_quantity = items.reduce((sum, item) => sum + item.quantity, 0);
  return {
    cart_id: cartId,
    items,
    subtotal,
    total_quantity
  };
}

// All cart endpoints require authenticated CUSTOMER
// GET /api/cart
function getRoot(req, res, next) {
  try {
    const db = getDatabase();
    const cart = getOrCreateCart(db, req.customer.id);
    res.status(200).json(buildCartResponse(db, cart.id));
  } catch (err) {
    next(err);
  }
}
// POST /api/cart/items
function postItems(req, res, next) {
  try {
    const {
      variant_id,
      quantity
    } = req.body || {};
    const variantId = parsePositiveInt(variant_id, 'Mã biến thể');
    const qty = parsePositiveInt(quantity, 'Số lượng');
    const db = getDatabase();
    const variant = db.prepare(`SELECT pv.*, p.status AS product_status, p.name AS product_name, c.status AS category_status
         FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE pv.id = ?`).get(variantId);
    if (!variant || variant.status !== 'ACTIVE' || variant.product_status !== 'ACTIVE' || variant.category_status !== 'ACTIVE') {
      throw notFound('Biến thể sản phẩm không tồn tại hoặc đã ngừng bán');
    }
    if (variant.stock_quantity <= 0) {
      throw conflict(`Sản phẩm ${variant.product_name} (${variant.size}/${variant.color}) đã hết hàng`);
    }
    const cart = getOrCreateCart(db, req.customer.id);
    const existingItem = db.prepare('SELECT id, quantity FROM cart_items WHERE cart_id = ? AND variant_id = ?').get(cart.id, variantId);
    const newQuantity = (existingItem ? existingItem.quantity : 0) + qty;
    if (newQuantity > variant.stock_quantity) {
      throw conflict(`Số lượng yêu cầu (${newQuantity}) vượt quá tồn kho khả dụng (${variant.stock_quantity})`);
    }
    if (existingItem) {
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(newQuantity, existingItem.id);
    } else {
      db.prepare('INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES (?, ?, ?)').run(cart.id, variantId, newQuantity);
    }
    db.prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cart.id);
    res.status(201).json({
      message: 'Đã thêm sản phẩm vào giỏ hàng',
      ...buildCartResponse(db, cart.id)
    });
  } catch (err) {
    next(err);
  }
}
// PATCH /api/cart/items/:id
function patchItemsById(req, res, next) {
  try {
    const itemId = parsePositiveInt(req.params.id, 'Mã dòng giỏ hàng');
    const {
      quantity
    } = req.body || {};
    const qty = parsePositiveInt(quantity, 'Số lượng');
    const db = getDatabase();
    const cart = getOrCreateCart(db, req.customer.id);
    const item = db.prepare(`SELECT ci.id, ci.cart_id, ci.variant_id, pv.stock_quantity, pv.status AS variant_status, p.status AS product_status
         FROM cart_items ci
         JOIN product_variants pv ON pv.id = ci.variant_id
         JOIN products p ON p.id = pv.product_id
         WHERE ci.id = ? AND ci.cart_id = ?`).get(itemId, cart.id);
    if (!item) {
      throw notFound('Không tìm thấy sản phẩm trong giỏ hàng');
    }
    if (item.variant_status !== 'ACTIVE' || item.product_status !== 'ACTIVE') {
      throw badRequest('Sản phẩm không còn mở bán');
    }
    if (qty > item.stock_quantity) {
      throw conflict(`Số lượng (${qty}) vượt quá tồn kho khả dụng (${item.stock_quantity})`);
    }
    db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(qty, item.id);
    db.prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cart.id);
    res.status(200).json({
      message: 'Đã cập nhật số lượng giỏ hàng',
      ...buildCartResponse(db, cart.id)
    });
  } catch (err) {
    next(err);
  }
}
// DELETE /api/cart/items/:id
function deleteItemsById(req, res, next) {
  try {
    const itemId = parsePositiveInt(req.params.id, 'Mã dòng giỏ hàng');
    const db = getDatabase();
    const cart = getOrCreateCart(db, req.customer.id);
    const result = db.prepare('DELETE FROM cart_items WHERE id = ? AND cart_id = ?').run(itemId, cart.id);
    if (result.changes === 0) {
      throw notFound('Không tìm thấy sản phẩm trong giỏ hàng');
    }
    db.prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cart.id);
    res.status(200).json({
      message: 'Đã xóa sản phẩm khỏi giỏ hàng',
      ...buildCartResponse(db, cart.id)
    });
  } catch (err) {
    next(err);
  }
}
module.exports = {
  getRoot,
  postItems,
  patchItemsById,
  deleteItemsById,
  getOrCreateCart: getOrCreateCart,
  buildCartResponse: buildCartResponse
};
