const {
  getDatabase
} = require('../db/database');
const {
  notFound
} = require('../utils/errors');
const {
  parsePositiveInt
} = require('../utils/validators');
const {
  authenticate,
  requireRole
} = require('../middleware/auth');
const customerOnly = [authenticate, requireRole('CUSTOMER')];
// FR-25: Wishlist
function getWishlist(req, res, next) {
  try {
    const db = getDatabase();
    const items = db.prepare(`SELECT w.id AS wishlist_id, w.created_at,
                p.id, p.code, p.name, p.slug, p.base_price, p.status,
                COALESCE((SELECT MIN(pv.price) FROM product_variants pv WHERE pv.product_id = p.id AND pv.status = 'ACTIVE'), p.base_price) AS min_price,
                COALESCE((SELECT SUM(pv.stock_quantity) FROM product_variants pv WHERE pv.product_id = p.id AND pv.status = 'ACTIVE'), 0) AS total_stock,
                (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1) AS thumbnail
         FROM wishlists w
         JOIN products p ON p.id = w.product_id
         WHERE w.customer_id = ? AND p.status = 'ACTIVE'
         ORDER BY w.created_at DESC`).all(req.customer.id);
    res.status(200).json({
      items
    });
  } catch (err) {
    next(err);
  }
}
function postWishlistByProductId(req, res, next) {
  try {
    const productId = parsePositiveInt(req.params.productId, 'Mã sản phẩm');
    const db = getDatabase();
    const product = db.prepare("SELECT id FROM products WHERE id = ? AND status = 'ACTIVE'").get(productId);
    if (!product) {
      throw notFound('Không tìm thấy sản phẩm');
    }
    db.prepare('INSERT OR IGNORE INTO wishlists (customer_id, product_id) VALUES (?, ?)').run(req.customer.id, productId);
    res.status(201).json({
      message: 'Đã lưu vào danh sách yêu thích'
    });
  } catch (err) {
    next(err);
  }
}
function deleteWishlistByProductId(req, res, next) {
  try {
    const productId = parsePositiveInt(req.params.productId, 'Mã sản phẩm');
    const db = getDatabase();
    db.prepare('DELETE FROM wishlists WHERE customer_id = ? AND product_id = ?').run(req.customer.id, productId);
    res.status(200).json({
      message: 'Đã xóa khỏi danh sách yêu thích'
    });
  } catch (err) {
    next(err);
  }
}
// FR-26: Order Notifications
function getNotifications(req, res, next) {
  try {
    const db = getDatabase();
    const notifications = db.prepare('SELECT * FROM notifications WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 30').all(req.customer.id);
    const unread_count = notifications.filter(n => !n.is_read).length;
    res.status(200).json({
      notifications,
      unread_count
    });
  } catch (err) {
    next(err);
  }
}
function patchNotificationsByIdRead(req, res, next) {
  try {
    const db = getDatabase();
    if (req.params.id === 'all') {
      db.prepare('UPDATE notifications SET is_read = 1 WHERE customer_id = ?').run(req.customer.id);
    } else {
      const notifId = parsePositiveInt(req.params.id, 'Mã thông báo');
      db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND customer_id = ?').run(notifId, req.customer.id);
    }
    res.status(200).json({
      message: 'Đã đánh dấu đã đọc'
    });
  } catch (err) {
    next(err);
  }
}
module.exports = {
  getWishlist,
  postWishlistByProductId,
  deleteWishlistByProductId,
  getNotifications,
  patchNotificationsByIdRead
};
