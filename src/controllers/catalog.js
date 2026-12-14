const {
  getDatabase
} = require('../db/database');
const {
  badRequest,
  forbidden,
  notFound
} = require('../utils/errors');
const {
  authenticate,
  requireRole
} = require('../middleware/auth');

// GET /api/categories (Public)
function getCategories(_req, res, next) {
  try {
    const db = getDatabase();
    const categories = db.prepare(`SELECT c.id, c.name, c.slug, c.status, c.created_at,
                (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status = 'ACTIVE') AS product_count
         FROM categories c
         WHERE c.status = 'ACTIVE'
         ORDER BY c.id ASC`).all();
    res.status(200).json({
      categories
    });
  } catch (err) {
    next(err);
  }
}
// GET /api/products (Public - list, search, filter, sort, pagination)
function getProducts(req, res, next) {
  try {
    const db = getDatabase();
    const {
      q,
      search,
      category,
      minPrice,
      maxPrice,
      size,
      color,
      featured,
      sort = 'newest',
      page = '1',
      limit = '12'
    } = req.query;
    const keyword = (q || search || '').trim();
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 12));
    const offset = (pageNum - 1) * limitNum;
    const conditions = ["p.status = 'ACTIVE'", "c.status = 'ACTIVE'"];
    const params = [];
    if (keyword) {
      const like = `%${keyword}%`;
      conditions.push(`(p.name LIKE ? OR p.description LIKE ? OR p.code LIKE ? OR EXISTS (
           SELECT 1 FROM product_variants pv_s
           WHERE pv_s.product_id = p.id AND pv_s.status = 'ACTIVE' AND pv_s.sku LIKE ?
         ))`);
      params.push(like, like, like, like);
    }
    if (category) {
      if (/^\d+$/.test(String(category))) {
        conditions.push('p.category_id = ?');
        params.push(Number(category));
      } else {
        conditions.push('c.slug = ?');
        params.push(String(category));
      }
    }
    if (featured === '1' || featured === 'true') {
      conditions.push('p.is_featured = 1');
    }
    if (size) {
      conditions.push(`EXISTS (SELECT 1 FROM product_variants pv_sz WHERE pv_sz.product_id = p.id AND pv_sz.status = 'ACTIVE' AND LOWER(pv_sz.size) = LOWER(?))`);
      params.push(String(size).trim());
    }
    if (color) {
      conditions.push(`EXISTS (SELECT 1 FROM product_variants pv_cl WHERE pv_cl.product_id = p.id AND pv_cl.status = 'ACTIVE' AND LOWER(pv_cl.color) = LOWER(?))`);
      params.push(String(color).trim());
    }
    if (minPrice !== undefined && minPrice !== '') {
      const minP = Number(minPrice);
      if (Number.isNaN(minP) || minP < 0) {
        throw badRequest('Giá tối thiểu không hợp lệ');
      }
      conditions.push(`COALESCE((SELECT MIN(pv.price) FROM product_variants pv WHERE pv.product_id = p.id AND pv.status = 'ACTIVE'), p.base_price) >= ?`);
      params.push(minP);
    }
    if (maxPrice !== undefined && maxPrice !== '') {
      const maxP = Number(maxPrice);
      if (Number.isNaN(maxP) || maxP < 0) {
        throw badRequest('Giá tối đa không hợp lệ');
      }
      conditions.push(`COALESCE((SELECT MIN(pv.price) FROM product_variants pv WHERE pv.product_id = p.id AND pv.status = 'ACTIVE'), p.base_price) <= ?`);
      params.push(maxP);
    }
    const whereSql = conditions.join(' AND ');
    let orderBy = 'p.created_at DESC, p.id DESC';
    if (sort === 'price_asc') {
      orderBy = 'effective_price ASC, p.id DESC';
    } else if (sort === 'price_desc') {
      orderBy = 'effective_price DESC, p.id DESC';
    }
    const totalRow = db.prepare(`SELECT COUNT(*) AS total
         FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE ${whereSql}`).get(...params);
    const rows = db.prepare(`SELECT p.id, p.category_id, c.name AS category_name, c.slug AS category_slug,
                p.code, p.name, p.slug, p.description, p.base_price, p.status, p.is_featured, p.created_at,
                COALESCE((SELECT MIN(pv.price) FROM product_variants pv WHERE pv.product_id = p.id AND pv.status = 'ACTIVE'), p.base_price) AS effective_price,
                COALESCE((SELECT MAX(pv.price) FROM product_variants pv WHERE pv.product_id = p.id AND pv.status = 'ACTIVE'), p.base_price) AS max_price,
                COALESCE((SELECT SUM(pv.stock_quantity) FROM product_variants pv WHERE pv.product_id = p.id AND pv.status = 'ACTIVE'), 0) AS total_stock,
                (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1) AS thumbnail,
                COALESCE((SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.product_id = p.id), 0) AS avg_rating,
                (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id) AS review_count
         FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE ${whereSql}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`).all(...params, limitNum, offset);
    const getVariantsStmt = db.prepare(`SELECT id, sku, size, color, price, stock_quantity
       FROM product_variants
       WHERE product_id = ? AND status = 'ACTIVE'
       ORDER BY id ASC`);
    const getImagesStmt = db.prepare('SELECT id, image_url, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC');
    const products = rows.map(p => {
      const variants = getVariantsStmt.all(p.id);
      const images = getImagesStmt.all(p.id);
      const sizes = [...new Set(variants.map(v => v.size))];
      const colors = [...new Set(variants.map(v => v.color))];
      let stock_status = 'IN_STOCK';
      if (p.total_stock <= 0) stock_status = 'OUT_OF_STOCK';else if (p.total_stock <= 5) stock_status = 'LOW_STOCK';
      return {
        ...p,
        min_price: p.effective_price,
        stock_status,
        sizes,
        colors,
        images,
        variants
      };
    });
    const allVariantsFilters = db.prepare(`SELECT DISTINCT pv.size, pv.color
         FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE pv.status = 'ACTIVE' AND p.status = 'ACTIVE' AND c.status = 'ACTIVE'`).all();
    res.status(200).json({
      products,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: totalRow.total,
        total_pages: Math.max(1, Math.ceil(totalRow.total / limitNum))
      },
      filters: {
        sizes: [...new Set(allVariantsFilters.map(v => v.size))],
        colors: [...new Set(allVariantsFilters.map(v => v.color))]
      }
    });
  } catch (err) {
    next(err);
  }
}
// GET /api/products/:id (Public - detail + variants + images + reviews)
function getProductsById(req, res, next) {
  try {
    const db = getDatabase();
    const idOrSlug = req.params.id;
    const isNumeric = /^\d+$/.test(idOrSlug);
    const product = db.prepare(`SELECT p.id, p.category_id, c.name AS category_name, c.slug AS category_slug,
                p.code, p.name, p.slug, p.description, p.base_price, p.status, p.is_featured, p.created_at
         FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE ${isNumeric ? 'p.id = ?' : 'p.slug = ?'} AND p.status = 'ACTIVE' AND c.status = 'ACTIVE'`).get(isNumeric ? Number(idOrSlug) : idOrSlug);
    if (!product) {
      throw notFound('Không tìm thấy sản phẩm');
    }
    const images = db.prepare('SELECT id, image_url, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC').all(product.id);
    const variants = db.prepare(`SELECT id, product_id, sku, size, color, price, stock_quantity, status
         FROM product_variants
         WHERE product_id = ? AND status = 'ACTIVE'
         ORDER BY id ASC`).all(product.id);
    const reviews = db.prepare(`SELECT r.id, r.rating, r.comment, r.created_at, c.full_name AS customer_name
         FROM reviews r
         JOIN customers c ON c.id = r.customer_id
         WHERE r.product_id = ?
         ORDER BY r.created_at DESC, r.id DESC`).all(product.id);
    const totalStock = variants.reduce((sum, v) => sum + v.stock_quantity, 0);
    const avgRating = reviews.length > 0 ? Math.round(reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length * 10) / 10 : 0;
    res.status(200).json({
      product: {
        ...product,
        total_stock: totalStock,
        sizes: [...new Set(variants.map(v => v.size))],
        colors: [...new Set(variants.map(v => v.color))],
        images,
        variants,
        reviews,
        rating_summary: {
          average: avgRating,
          count: reviews.length
        }
      }
    });
  } catch (err) {
    next(err);
  }
}
// POST /api/products/:id/reviews (Customer - FR-22)
function postProductsByIdReviews(req, res, next) {
  try {
    const db = getDatabase();
    const productId = Number(req.params.id);
    if (!Number.isInteger(productId) || productId <= 0) {
      throw badRequest('Mã sản phẩm không hợp lệ');
    }
    const product = db.prepare("SELECT id FROM products WHERE id = ? AND status = 'ACTIVE'").get(productId);
    if (!product) {
      throw notFound('Không tìm thấy sản phẩm');
    }
    const deliveredPurchase = db.prepare(`SELECT o.id
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         WHERE o.customer_id = ? AND o.status = 'DELIVERED' AND oi.product_id = ?
         LIMIT 1`).get(req.customer.id, productId);
    if (!deliveredPurchase) {
      throw forbidden('Chỉ khách hàng đã mua và nhận hàng thành công mới được đánh giá sản phẩm này');
    }
    const {
      rating,
      comment = ''
    } = req.body || {};
    const ratingNum = Number(rating);
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      throw badRequest('Điểm đánh giá phải từ 1 đến 5 sao');
    }
    const cleanComment = String(comment || '').trim();
    db.prepare(`INSERT INTO reviews (customer_id, product_id, rating, comment)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(customer_id, product_id)
       DO UPDATE SET rating = excluded.rating, comment = excluded.comment, created_at = datetime('now')`).run(req.customer.id, productId, ratingNum, cleanComment);
    const review = db.prepare(`SELECT r.id, r.rating, r.comment, r.created_at, c.full_name AS customer_name
         FROM reviews r
         JOIN customers c ON c.id = r.customer_id
         WHERE r.customer_id = ? AND r.product_id = ?`).get(req.customer.id, productId);
    res.status(201).json({
      message: 'Đánh giá sản phẩm thành công',
      review
    });
  } catch (err) {
    next(err);
  }
}
module.exports = {
  getCategories,
  getProducts,
  getProductsById,
  postProductsByIdReviews
};
