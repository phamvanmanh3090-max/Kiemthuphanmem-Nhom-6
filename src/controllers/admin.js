const {
  getDatabase,
  runInTransaction
} = require('../db/database');
const {
  badRequest,
  notFound,
  conflict
} = require('../utils/errors');
const {
  parsePositiveInt,
  parseNonNegativeInt,
  slugify
} = require('../utils/validators');
const {
  authenticate,
  requireRole,
  logAudit
} = require('../middleware/auth');
const {
  formatOrder,
  restoreOrderStock
} = require('./orders');
const ORDER_TRANSITIONS = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['SHIPPING'],
  SHIPPING: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: []
};
const STATUS_LABELS_VI = {
  PENDING: 'Chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  PROCESSING: 'Đang chuẩn bị hàng',
  SHIPPING: 'Đang giao hàng',
  DELIVERED: 'Đã giao hàng',
  CANCELLED: 'Đã hủy'
};
// GET /api/admin/dashboard (FR-23)
function getDashboard(_req, res, next) {
  try {
    const db = getDatabase();
    const orderStats = db.prepare(`SELECT
           COUNT(*) AS total_orders,
           SUM(CASE WHEN status != 'CANCELLED' THEN total ELSE 0 END) AS total_revenue,
           SUM(CASE WHEN status = 'DELIVERED' THEN total ELSE 0 END) AS delivered_revenue,
           SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pending_orders,
           SUM(CASE WHEN status = 'CONFIRMED' THEN 1 ELSE 0 END) AS confirmed_orders,
           SUM(CASE WHEN status = 'PROCESSING' THEN 1 ELSE 0 END) AS processing_orders,
           SUM(CASE WHEN status = 'SHIPPING' THEN 1 ELSE 0 END) AS shipping_orders,
           SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS delivered_orders,
           SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_orders
         FROM orders`).get();
    const paidStats = db.prepare(`SELECT
           COALESCE(SUM(CASE WHEN p.status = 'PAID' THEN p.amount ELSE 0 END), 0) AS paid_amount,
           COALESCE(SUM(CASE WHEN p.status = 'UNPAID' THEN p.amount ELSE 0 END), 0) AS unpaid_amount
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE o.status != 'CANCELLED'`).get();
    const totalCustomers = db.prepare('SELECT COUNT(*) AS cnt FROM customers').get().cnt;
    const totalProducts = db.prepare("SELECT COUNT(*) AS cnt FROM products WHERE status = 'ACTIVE'").get().cnt;
    const lowStockVariants = db.prepare(`SELECT pv.id, pv.sku, pv.size, pv.color, pv.stock_quantity, p.name AS product_name
         FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         WHERE pv.status = 'ACTIVE' AND p.status = 'ACTIVE' AND pv.stock_quantity <= 5
         ORDER BY pv.stock_quantity ASC, pv.id ASC
         LIMIT 10`).all();
    const topProducts = db.prepare(`SELECT oi.product_id, oi.product_name,
                SUM(oi.quantity) AS total_sold,
                SUM(oi.unit_price * oi.quantity) AS total_sales
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.status != 'CANCELLED'
         GROUP BY oi.product_id, oi.product_name
         ORDER BY total_sold DESC
         LIMIT 5`).all();
    const recentOrders = db.prepare(`SELECT o.id, o.order_code, o.total, o.status, o.created_at, c.full_name AS customer_name,
                p.status AS payment_status
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         LEFT JOIN payments p ON p.order_id = o.id
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT 6`).all();
    res.status(200).json({
      summary: {
        total_orders: orderStats.total_orders || 0,
        total_revenue: orderStats.total_revenue || 0,
        delivered_revenue: orderStats.delivered_revenue || 0,
        paid_amount: paidStats.paid_amount || 0,
        unpaid_amount: paidStats.unpaid_amount || 0,
        total_customers: totalCustomers,
        total_products: totalProducts,
        status_breakdown: {
          PENDING: orderStats.pending_orders || 0,
          CONFIRMED: orderStats.confirmed_orders || 0,
          PROCESSING: orderStats.processing_orders || 0,
          SHIPPING: orderStats.shipping_orders || 0,
          DELIVERED: orderStats.delivered_orders || 0,
          CANCELLED: orderStats.cancelled_orders || 0
        }
      },
      top_products: topProducts,
      low_stock_variants: lowStockVariants,
      recent_orders: recentOrders
    });
  } catch (err) {
    next(err);
  }
}
// ================= CATEGORIES (FR-15) =================
function getCategories(_req, res, next) {
  try {
    const db = getDatabase();
    const categories = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
         FROM categories c
         ORDER BY c.id ASC`).all();
    res.status(200).json({
      categories
    });
  } catch (err) {
    next(err);
  }
}
function postCategories(req, res, next) {
  try {
    const {
      name,
      slug,
      status = 'ACTIVE'
    } = req.body || {};
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      throw badRequest('Tên danh mục phải có ít nhất 2 ký tự');
    }
    const cleanStatus = ['ACTIVE', 'HIDDEN'].includes(status) ? status : 'ACTIVE';
    const cleanSlug = slugify(slug || name);
    if (!cleanSlug) throw badRequest('Slug danh mục không hợp lệ');
    const db = getDatabase();
    const existing = db.prepare('SELECT id FROM categories WHERE slug = ?').get(cleanSlug);
    if (existing) {
      throw conflict('Danh mục hoặc slug đã tồn tại');
    }
    const result = db.prepare('INSERT INTO categories (name, slug, status) VALUES (?, ?, ?)').run(name.trim(), cleanSlug, cleanStatus);
    const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(result.lastInsertRowid));
    logAudit(db, req.user.id, 'ADMIN_CREATE_CATEGORY', {
      id: category.id,
      name: category.name
    });
    res.status(201).json({
      message: 'Tạo danh mục thành công',
      category
    });
  } catch (err) {
    next(err);
  }
}
function putCategoriesById(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id, 'Mã danh mục');
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!existing) throw notFound('Không tìm thấy danh mục');
    const {
      name,
      slug,
      status
    } = req.body || {};
    const newName = name !== undefined ? String(name).trim() : existing.name;
    if (newName.length < 2) throw badRequest('Tên danh mục phải có ít nhất 2 ký tự');
    const newSlug = slug !== undefined ? slugify(slug) : existing.slug;
    const newStatus = status !== undefined ? status : existing.status;
    if (!['ACTIVE', 'HIDDEN'].includes(newStatus)) throw badRequest('Trạng thái danh mục không hợp lệ');
    const dup = db.prepare('SELECT id FROM categories WHERE slug = ? AND id != ?').get(newSlug, id);
    if (dup) throw conflict('Slug danh mục đã được sử dụng');
    db.prepare('UPDATE categories SET name = ?, slug = ?, status = ? WHERE id = ?').run(newName, newSlug, newStatus, id);
    const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    logAudit(db, req.user.id, 'ADMIN_UPDATE_CATEGORY', {
      id
    });
    res.status(200).json({
      message: 'Cập nhật danh mục thành công',
      category
    });
  } catch (err) {
    next(err);
  }
}
function deleteCategoriesById(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id, 'Mã danh mục');
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!existing) throw notFound('Không tìm thấy danh mục');
    db.prepare("UPDATE categories SET status = 'HIDDEN' WHERE id = ?").run(id);
    logAudit(db, req.user.id, 'ADMIN_HIDE_CATEGORY', {
      id
    });
    res.status(200).json({
      message: 'Đã ẩn danh mục'
    });
  } catch (err) {
    next(err);
  }
}
// ================= PRODUCTS (FR-16) =================
function getProducts(_req, res, next) {
  try {
    const db = getDatabase();
    const rows = db.prepare(`SELECT p.*, c.name AS category_name,
                COALESCE((SELECT SUM(pv.stock_quantity) FROM product_variants pv WHERE pv.product_id = p.id), 0) AS total_stock,
                (SELECT COUNT(*) FROM product_variants pv WHERE pv.product_id = p.id) AS variant_count,
                (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1) AS thumbnail
         FROM products p
         JOIN categories c ON c.id = p.category_id
         ORDER BY p.id DESC`).all();
    const getVariants = db.prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC');
    const getImages = db.prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC');
    const products = rows.map(p => ({
      ...p,
      variants: getVariants.all(p.id),
      images: getImages.all(p.id)
    }));
    res.status(200).json({
      products
    });
  } catch (err) {
    next(err);
  }
}
function postProducts(req, res, next) {
  try {
    const {
      category_id,
      code,
      name,
      slug,
      description = '',
      base_price,
      status = 'ACTIVE',
      is_featured = 0,
      images = []
    } = req.body || {};
    const catId = parsePositiveInt(category_id, 'Danh mục');
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      throw badRequest('Tên sản phẩm phải có ít nhất 2 ký tự');
    }
    const basePrice = parseNonNegativeInt(base_price, 'Giá gốc');
    if (!['ACTIVE', 'HIDDEN'].includes(status)) {
      throw badRequest('Trạng thái sản phẩm không hợp lệ');
    }
    const db = getDatabase();
    const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(catId);
    if (!cat) throw badRequest('Danh mục không tồn tại');
    const cleanSlug = slugify(slug || name) || `sp-${Date.now()}`;
    const cleanCode = code ? String(code).trim().toUpperCase() : `AM-${Date.now().toString().slice(-5)}`;
    if (db.prepare('SELECT id FROM products WHERE code = ?').get(cleanCode)) {
      throw conflict('Mã sản phẩm đã tồn tại');
    }
    if (db.prepare('SELECT id FROM products WHERE slug = ?').get(cleanSlug)) {
      throw conflict('Slug sản phẩm đã tồn tại');
    }
    const product = runInTransaction(db, () => {
      const result = db.prepare(`INSERT INTO products (category_id, code, name, slug, description, base_price, status, is_featured)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(catId, cleanCode, name.trim(), cleanSlug, String(description).trim(), basePrice, status, is_featured ? 1 : 0);
      const productId = Number(result.lastInsertRowid);
      const imgList = Array.isArray(images) && images.length > 0 ? images : ['/images/garment-shirt.svg'];
      const insertImg = db.prepare('INSERT INTO product_images (product_id, image_url, sort_order) VALUES (?, ?, ?)');
      imgList.forEach((url, idx) => {
        if (url && String(url).trim()) {
          insertImg.run(productId, String(url).trim(), idx);
        }
      });
      logAudit(db, req.user.id, 'ADMIN_CREATE_PRODUCT', {
        id: productId,
        code: cleanCode
      });
      return db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    });
    res.status(201).json({
      message: 'Tạo sản phẩm thành công',
      product
    });
  } catch (err) {
    next(err);
  }
}
function putProductsById(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id, 'Mã sản phẩm');
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) throw notFound('Không tìm thấy sản phẩm');
    const {
      category_id,
      code,
      name,
      slug,
      description,
      base_price,
      status,
      is_featured,
      images
    } = req.body || {};
    const newCatId = category_id !== undefined ? parsePositiveInt(category_id, 'Danh mục') : existing.category_id;
    const newName = name !== undefined ? String(name).trim() : existing.name;
    if (newName.length < 2) throw badRequest('Tên sản phẩm phải có ít nhất 2 ký tự');
    const newPrice = base_price !== undefined ? parseNonNegativeInt(base_price, 'Giá gốc') : existing.base_price;
    const newStatus = status !== undefined ? status : existing.status;
    if (!['ACTIVE', 'HIDDEN'].includes(newStatus)) throw badRequest('Trạng thái sản phẩm không hợp lệ');
    const newCode = code !== undefined ? String(code).trim().toUpperCase() : existing.code;
    const newSlug = slug !== undefined ? slugify(slug) : existing.slug;
    const newDesc = description !== undefined ? String(description).trim() : existing.description;
    const newFeatured = is_featured !== undefined ? is_featured ? 1 : 0 : existing.is_featured;
    if (!db.prepare('SELECT id FROM categories WHERE id = ?').get(newCatId)) {
      throw badRequest('Danh mục không tồn tại');
    }
    if (db.prepare('SELECT id FROM products WHERE code = ? AND id != ?').get(newCode, id)) {
      throw conflict('Mã sản phẩm đã tồn tại');
    }
    if (db.prepare('SELECT id FROM products WHERE slug = ? AND id != ?').get(newSlug, id)) {
      throw conflict('Slug sản phẩm đã tồn tại');
    }
    const updated = runInTransaction(db, () => {
      db.prepare(`UPDATE products
         SET category_id = ?, code = ?, name = ?, slug = ?, description = ?, base_price = ?, status = ?, is_featured = ?
         WHERE id = ?`).run(newCatId, newCode, newName, newSlug, newDesc, newPrice, newStatus, newFeatured, id);
      if (Array.isArray(images)) {
        db.prepare('DELETE FROM product_images WHERE product_id = ?').run(id);
        const insertImg = db.prepare('INSERT INTO product_images (product_id, image_url, sort_order) VALUES (?, ?, ?)');
        images.forEach((url, idx) => {
          if (url && String(url).trim()) {
            insertImg.run(id, String(url).trim(), idx);
          }
        });
      }
      logAudit(db, req.user.id, 'ADMIN_UPDATE_PRODUCT', {
        id
      });
      return db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    });
    res.status(200).json({
      message: 'Cập nhật sản phẩm thành công',
      product: updated
    });
  } catch (err) {
    next(err);
  }
}
function deleteProductsById(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id, 'Mã sản phẩm');
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) throw notFound('Không tìm thấy sản phẩm');

    // BR-13: Soft hide product so historical orders remain intact
    db.prepare("UPDATE products SET status = 'HIDDEN' WHERE id = ?").run(id);
    logAudit(db, req.user.id, 'ADMIN_HIDE_PRODUCT', {
      id
    });
    res.status(200).json({
      message: 'Đã ẩn sản phẩm khỏi cửa hàng'
    });
  } catch (err) {
    next(err);
  }
}
// ================= VARIANTS & STOCK (FR-17) =================
function getVariants(req, res, next) {
  try {
    const db = getDatabase();
    const {
      product_id
    } = req.query;
    let variants;
    if (product_id) {
      variants = db.prepare(`SELECT pv.*, p.name AS product_name, p.code AS product_code
           FROM product_variants pv
           JOIN products p ON p.id = pv.product_id
           WHERE pv.product_id = ?
           ORDER BY pv.id ASC`).all(parsePositiveInt(product_id, 'Mã sản phẩm'));
    } else {
      variants = db.prepare(`SELECT pv.*, p.name AS product_name, p.code AS product_code
           FROM product_variants pv
           JOIN products p ON p.id = pv.product_id
           ORDER BY pv.id DESC`).all();
    }
    res.status(200).json({
      variants
    });
  } catch (err) {
    next(err);
  }
}
function postVariants(req, res, next) {
  try {
    const {
      product_id,
      sku,
      size,
      color,
      price,
      stock_quantity,
      status = 'ACTIVE'
    } = req.body || {};
    const productId = parsePositiveInt(product_id, 'Sản phẩm');
    if (!sku || typeof sku !== 'string' || sku.trim().length < 2) {
      throw badRequest('SKU biến thể không hợp lệ');
    }
    if (!size || typeof size !== 'string' || !size.trim()) {
      throw badRequest('Vui lòng nhập kích cỡ (size)');
    }
    if (!color || typeof color !== 'string' || !color.trim()) {
      throw badRequest('Vui lòng nhập màu sắc');
    }
    const cleanPrice = parseNonNegativeInt(price, 'Giá biến thể');
    const cleanStock = parseNonNegativeInt(stock_quantity, 'Số lượng tồn kho');
    if (!['ACTIVE', 'HIDDEN'].includes(status)) {
      throw badRequest('Trạng thái biến thể không hợp lệ');
    }
    const db = getDatabase();
    if (!db.prepare('SELECT id FROM products WHERE id = ?').get(productId)) {
      throw notFound('Không tìm thấy sản phẩm');
    }
    const cleanSku = sku.trim().toUpperCase();
    const cleanSize = size.trim().toUpperCase();
    const cleanColor = color.trim();
    if (db.prepare('SELECT id FROM product_variants WHERE sku = ?').get(cleanSku)) {
      throw conflict('SKU đã tồn tại');
    }
    if (db.prepare('SELECT id FROM product_variants WHERE product_id = ? AND UPPER(size) = ? AND LOWER(color) = LOWER(?)').get(productId, cleanSize, cleanColor)) {
      throw conflict('Biến thể (sản phẩm + size + màu) đã tồn tại');
    }
    const result = db.prepare(`INSERT INTO product_variants (product_id, sku, size, color, price, stock_quantity, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`).run(productId, cleanSku, cleanSize, cleanColor, cleanPrice, cleanStock, status);
    const variant = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(Number(result.lastInsertRowid));
    logAudit(db, req.user.id, 'ADMIN_CREATE_VARIANT', {
      id: variant.id,
      sku: cleanSku
    });
    res.status(201).json({
      message: 'Thêm biến thể thành công',
      variant
    });
  } catch (err) {
    next(err);
  }
}
function putVariantsByIdStock(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id, 'Mã biến thể');
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(id);
    if (!existing) throw notFound('Không tìm thấy biến thể');
    const {
      stock_quantity,
      price,
      status
    } = req.body || {};
    if (stock_quantity === undefined && price === undefined && status === undefined) {
      throw badRequest('Vui lòng cung cấp dữ liệu cần cập nhật');
    }
    const newStock = stock_quantity !== undefined ? parseNonNegativeInt(stock_quantity, 'Tồn kho') : existing.stock_quantity;
    const newPrice = price !== undefined ? parseNonNegativeInt(price, 'Giá biến thể') : existing.price;
    const newStatus = status !== undefined ? status : existing.status;
    if (!['ACTIVE', 'HIDDEN'].includes(newStatus)) {
      throw badRequest('Trạng thái biến thể không hợp lệ');
    }
    db.prepare('UPDATE product_variants SET stock_quantity = ?, price = ?, status = ? WHERE id = ?').run(newStock, newPrice, newStatus, id);
    const variant = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(id);
    logAudit(db, req.user.id, 'ADMIN_UPDATE_STOCK', {
      id,
      stock_quantity: newStock
    });
    res.status(200).json({
      message: 'Cập nhật tồn kho thành công',
      variant
    });
  } catch (err) {
    next(err);
  }
}
// ================= ORDERS (FR-18) =================
function getOrders(req, res, next) {
  try {
    const db = getDatabase();
    const {
      status,
      q
    } = req.query;
    const conditions = [];
    const params = [];
    if (status) {
      conditions.push('o.status = ?');
      params.push(String(status).toUpperCase());
    }
    if (q && String(q).trim()) {
      const like = `%${String(q).trim()}%`;
      conditions.push('(o.order_code LIKE ? OR c.full_name LIKE ? OR c.phone LIKE ?)');
      params.push(like, like, like);
    }
    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT o.id
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         ${whereSql}
         ORDER BY o.created_at DESC, o.id DESC`).all(...params);
    const orders = rows.map(r => formatOrder(db, r.id));
    res.status(200).json({
      orders
    });
  } catch (err) {
    next(err);
  }
}
function patchOrdersByIdStatus(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id, 'Mã đơn hàng');
    const {
      status: nextStatusRaw,
      mark_paid
    } = req.body || {};
    if (!nextStatusRaw || typeof nextStatusRaw !== 'string') {
      throw badRequest('Vui lòng chọn trạng thái mới');
    }
    const nextStatus = nextStatusRaw.trim().toUpperCase();
    if (!ORDER_TRANSITIONS[nextStatus]) {
      throw badRequest('Trạng thái đơn hàng không hợp lệ');
    }
    const db = getDatabase();
    const updatedOrder = runInTransaction(db, () => {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
      if (!order) throw notFound('Không tìm thấy đơn hàng');
      const allowed = ORDER_TRANSITIONS[order.status] || [];
      if (!allowed.includes(nextStatus)) {
        throw conflict(`Không thể chuyển trạng thái từ ${order.status} sang ${nextStatus}`);
      }
      if (nextStatus === 'CANCELLED') {
        if (order.stock_restored === 0) {
          restoreOrderStock(db, order.id);
        }
        db.prepare("UPDATE orders SET status = 'CANCELLED', stock_restored = 1, updated_at = datetime('now') WHERE id = ?").run(order.id);
      } else {
        db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(nextStatus, order.id);
      }
      if (nextStatus === 'DELIVERED' && mark_paid === true) {
        db.prepare("UPDATE payments SET status = 'PAID', paid_at = datetime('now') WHERE order_id = ?").run(order.id);
      }
      db.prepare('INSERT INTO notifications (customer_id, order_id, title, message) VALUES (?, ?, ?, ?)').run(order.customer_id, order.id, 'Cập nhật đơn hàng', `Đơn hàng ${order.order_code} đã chuyển sang trạng thái: ${STATUS_LABELS_VI[nextStatus] || nextStatus}.`);
      logAudit(db, req.user.id, 'ADMIN_UPDATE_ORDER_STATUS', {
        orderId: order.id,
        from: order.status,
        to: nextStatus
      });
      return formatOrder(db, order.id);
    });
    res.status(200).json({
      message: 'Cập nhật trạng thái đơn hàng thành công',
      order: updatedOrder
    });
  } catch (err) {
    next(err);
  }
}
// PATCH /api/admin/orders/:id/payment (BR-10: mark COD as PAID)
function patchOrdersByIdPayment(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id, 'Mã đơn hàng');
    const db = getDatabase();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (!order) throw notFound('Không tìm thấy đơn hàng');
    if (order.status === 'CANCELLED') {
      throw conflict('Không thể xác nhận thanh toán cho đơn hàng đã hủy');
    }
    db.prepare("UPDATE payments SET status = 'PAID', paid_at = datetime('now') WHERE order_id = ?").run(id);
    logAudit(db, req.user.id, 'ADMIN_MARK_COD_PAID', {
      orderId: id
    });
    res.status(200).json({
      message: 'Đã xác nhận thu tiền COD',
      order: formatOrder(db, id)
    });
  } catch (err) {
    next(err);
  }
}
// ================= CUSTOMERS (FR-19) =================
function getCustomers(_req, res, next) {
  try {
    const db = getDatabase();
    const customers = db.prepare(`SELECT c.id, c.user_id, c.full_name, c.phone, c.created_at, u.email,
                (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS order_count,
                COALESCE((SELECT SUM(o.total) FROM orders o WHERE o.customer_id = c.id AND o.status != 'CANCELLED'), 0) AS total_spent
         FROM customers c
         JOIN users u ON u.id = c.user_id
         ORDER BY c.id DESC`).all();
    res.status(200).json({
      customers
    });
  } catch (err) {
    next(err);
  }
}
// ================= PROMOTIONS (FR-21) =================
function getPromotions(_req, res, next) {
  try {
    const db = getDatabase();
    const promotions = db.prepare('SELECT * FROM promotions ORDER BY id DESC').all();
    res.status(200).json({
      promotions
    });
  } catch (err) {
    next(err);
  }
}
function postPromotions(req, res, next) {
  try {
    const {
      code,
      discount_type,
      discount_value,
      min_order_amount = 0,
      max_discount = null,
      starts_at,
      ends_at,
      usage_limit = 100,
      status = 'ACTIVE'
    } = req.body || {};
    if (!code || typeof code !== 'string' || code.trim().length < 3) {
      throw badRequest('Mã khuyến mãi phải có ít nhất 3 ký tự');
    }
    if (!['PERCENT', 'FIXED'].includes(discount_type)) {
      throw badRequest('Loại giảm giá phải là PERCENT hoặc FIXED');
    }
    const val = parsePositiveInt(discount_value, 'Giá trị giảm');
    if (discount_type === 'PERCENT' && val > 100) {
      throw badRequest('Phần trăm giảm giá không được vượt quá 100%');
    }
    const minOrder = parseNonNegativeInt(min_order_amount, 'Đơn tối thiểu');
    const limit = parsePositiveInt(usage_limit, 'Giới hạn lượt dùng');
    const maxDisc = max_discount !== null && max_discount !== '' ? parsePositiveInt(max_discount, 'Giảm tối đa') : null;
    if (!starts_at || !ends_at) {
      throw badRequest('Vui lòng chọn thời gian bắt đầu và kết thúc');
    }
    if (new Date(starts_at) >= new Date(ends_at)) {
      throw badRequest('Thời gian kết thúc phải sau thời gian bắt đầu');
    }
    if (!['ACTIVE', 'HIDDEN'].includes(status)) {
      throw badRequest('Trạng thái khuyến mãi không hợp lệ');
    }
    const cleanCode = code.trim().toUpperCase();
    const db = getDatabase();
    if (db.prepare('SELECT id FROM promotions WHERE code = ?').get(cleanCode)) {
      throw conflict('Mã khuyến mãi đã tồn tại');
    }
    const resInsert = db.prepare(`INSERT INTO promotions
         (code, discount_type, discount_value, min_order_amount, max_discount, starts_at, ends_at, usage_limit, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(cleanCode, discount_type, val, minOrder, maxDisc, new Date(starts_at).toISOString(), new Date(ends_at).toISOString(), limit, status);
    const promotion = db.prepare('SELECT * FROM promotions WHERE id = ?').get(Number(resInsert.lastInsertRowid));
    logAudit(db, req.user.id, 'ADMIN_CREATE_PROMOTION', {
      id: promotion.id,
      code: cleanCode
    });
    res.status(201).json({
      message: 'Tạo mã khuyến mãi thành công',
      promotion
    });
  } catch (err) {
    next(err);
  }
}
function putPromotionsById(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id, 'Mã khuyến mãi');
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM promotions WHERE id = ?').get(id);
    if (!existing) throw notFound('Không tìm thấy mã khuyến mãi');
    const {
      status,
      usage_limit
    } = req.body || {};
    const newStatus = status !== undefined ? status : existing.status;
    if (!['ACTIVE', 'HIDDEN'].includes(newStatus)) throw badRequest('Trạng thái không hợp lệ');
    const newLimit = usage_limit !== undefined ? parsePositiveInt(usage_limit, 'Giới hạn lượt dùng') : existing.usage_limit;
    db.prepare('UPDATE promotions SET status = ?, usage_limit = ? WHERE id = ?').run(newStatus, newLimit, id);
    const promotion = db.prepare('SELECT * FROM promotions WHERE id = ?').get(id);
    res.status(200).json({
      message: 'Cập nhật khuyến mãi thành công',
      promotion
    });
  } catch (err) {
    next(err);
  }
}
module.exports = {
  getDashboard,
  getCategories,
  postCategories,
  putCategoriesById,
  deleteCategoriesById,
  getProducts,
  postProducts,
  putProductsById,
  deleteProductsById,
  getVariants,
  postVariants,
  putVariantsByIdStock,
  getOrders,
  patchOrdersByIdStatus,
  patchOrdersByIdPayment,
  getCustomers,
  getPromotions,
  postPromotions,
  putPromotionsById
};
