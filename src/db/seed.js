const { getDatabase, runInTransaction } = require('./database');
const { hashPassword } = require('../utils/auth');

function seedDatabase(db, { force = false } = {}) {
  const existingUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (existingUsers > 0 && !force) {
    return;
  }

  runInTransaction(db, () => {
    if (force) {
      db.exec(`
        DELETE FROM audit_logs;
        DELETE FROM notifications;
        DELETE FROM wishlists;
        DELETE FROM reviews;
        DELETE FROM payments;
        DELETE FROM order_items;
        DELETE FROM orders;
        DELETE FROM cart_items;
        DELETE FROM carts;
        DELETE FROM product_variants;
        DELETE FROM product_images;
        DELETE FROM products;
        DELETE FROM categories;
        DELETE FROM addresses;
        DELETE FROM customers;
        DELETE FROM promotions;
        DELETE FROM revoked_tokens;
        DELETE FROM users;
      `);
    }

    // 1. Admin & Demo Customer
    const adminRes = db
      .prepare("INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'ADMIN')")
      .run('admin@anhmen.vn', hashPassword('Admin123'));
    const adminId = Number(adminRes.lastInsertRowid);

    const custUserRes = db
      .prepare("INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'CUSTOMER')")
      .run('khachhang@anhmen.vn', hashPassword('Customer123'));
    const custUserId = Number(custUserRes.lastInsertRowid);

    const custRes = db
      .prepare('INSERT INTO customers (user_id, full_name, phone) VALUES (?, ?, ?)')
      .run(custUserId, 'Nguyễn Minh Anh', '0909123456');
    const customerId = Number(custRes.lastInsertRowid);

    db.prepare('INSERT INTO carts (customer_id) VALUES (?)').run(customerId);

    db.prepare(
      'INSERT INTO addresses (customer_id, recipient, phone, address_line, province, ward, is_default) VALUES (?, ?, ?, ?, ?, ?, 1)'
    ).run(customerId, 'Nguyễn Minh Anh', '0909123456', '128 Nguyễn Huệ', 'TP. Hồ Chí Minh', 'Phường Bến Nghé, Quận 1');

    // 2. Categories
    const categoriesData = [
      { name: 'Áo Sơ Mi', slug: 'ao-so-mi' },
      { name: 'Áo Polo & Thun', slug: 'ao-polo-thun' },
      { name: 'Quần Âu & Kaki', slug: 'quan-au-kaki' },
      { name: 'Quần Jeans', slug: 'quan-jeans' },
      { name: 'Áo Khoác & Blazer', slug: 'ao-khoac-blazer' },
    ];
    const catIds = {};
    const insertCat = db.prepare("INSERT INTO categories (name, slug, status) VALUES (?, ?, 'ACTIVE')");
    for (const c of categoriesData) {
      const r = insertCat.run(c.name, c.slug);
      catIds[c.slug] = Number(r.lastInsertRowid);
    }

    // 3. Products + Images + Variants
    const productsData = [
      {
        category: 'ao-so-mi',
        code: 'AM-SM01',
        name: 'Áo Sơ Mi Oxford Dài Tay Classic',
        slug: 'ao-so-mi-oxford-dai-tay-classic',
        description:
          'Chất liệu cotton Oxford dệt dày dặn, thoáng mát, ít nhăn. Phom dáng Regular Fit tôn vai và giữ form chuẩn cho môi trường công sở lẫn dạo phố.',
        base_price: 450000,
        is_featured: 1,
        images: ['/images/garment-shirt.svg', '/images/garment-shirt-detail.svg'],
        variants: [
          { sku: 'AM-SM01-TR-M', size: 'M', color: 'Trắng', price: 450000, stock: 18 },
          { sku: 'AM-SM01-TR-L', size: 'L', color: 'Trắng', price: 450000, stock: 12 },
          { sku: 'AM-SM01-TR-XL', size: 'XL', color: 'Trắng', price: 450000, stock: 0 },
          { sku: 'AM-SM01-NV-M', size: 'M', color: 'Xanh Navy', price: 450000, stock: 10 },
          { sku: 'AM-SM01-NV-L', size: 'L', color: 'Xanh Navy', price: 450000, stock: 8 },
        ],
      },
      {
        category: 'ao-so-mi',
        code: 'AM-SM02',
        name: 'Áo Sơ Mi Linen Cổ Trụ Thoáng Mát',
        slug: 'ao-so-mi-linen-co-tru',
        description:
          'Vải Linen pha Cotton tự nhiên thấm hút vượt trội, thiết kế cổ trụ tối giản mang lại vẻ phóng khoáng, thanh lịch cho ngày hè.',
        base_price: 420000,
        is_featured: 0,
        images: ['/images/garment-shirt.svg'],
        variants: [
          { sku: 'AM-SM02-BE-M', size: 'M', color: 'Be', price: 420000, stock: 15 },
          { sku: 'AM-SM02-BE-L', size: 'L', color: 'Be', price: 420000, stock: 9 },
          { sku: 'AM-SM02-DE-L', size: 'L', color: 'Đen', price: 420000, stock: 7 },
        ],
      },
      {
        category: 'ao-polo-thun',
        code: 'AM-PL01',
        name: 'Áo Polo Pique Dệt Bo Cổ Tinh Tế',
        slug: 'ao-polo-pique-det-bo-co',
        description:
          'Vải cá sấu Pique co giãn 4 chiều, cổ dệt cứng cáp không bai dão sau nhiều lần giặt. Lựa chọn hoàn hảo cho phong cách Smart Casual.',
        base_price: 380000,
        is_featured: 1,
        images: ['/images/garment-polo.svg'],
        variants: [
          { sku: 'AM-PL01-DE-M', size: 'M', color: 'Đen', price: 380000, stock: 25 },
          { sku: 'AM-PL01-DE-L', size: 'L', color: 'Đen', price: 380000, stock: 20 },
          { sku: 'AM-PL01-NV-M', size: 'M', color: 'Xanh Navy', price: 380000, stock: 14 },
          { sku: 'AM-PL01-TR-L', size: 'L', color: 'Trắng', price: 380000, stock: 4 },
        ],
      },
      {
        category: 'ao-polo-thun',
        code: 'AM-TH01',
        name: 'Áo Thun Heavyweight Cotton 250GSM',
        slug: 'ao-thun-heavyweight-cotton-250gsm',
        description:
          '100% Cotton chải kỹ định lượng 250GSM đứng form, bề mặt mịn mượt không xù lông. Cổ tròn bo rib dày dặn.',
        base_price: 290000,
        is_featured: 1,
        images: ['/images/garment-tshirt.svg'],
        variants: [
          { sku: 'AM-TH01-DE-S', size: 'S', color: 'Đen', price: 290000, stock: 16 },
          { sku: 'AM-TH01-DE-M', size: 'M', color: 'Đen', price: 290000, stock: 22 },
          { sku: 'AM-TH01-XA-L', size: 'L', color: 'Xám', price: 290000, stock: 11 },
          { sku: 'AM-TH01-TR-M', size: 'M', color: 'Trắng', price: 290000, stock: 19 },
        ],
      },
      {
        category: 'quan-au-kaki',
        code: 'AM-QA01',
        name: 'Quần Âu Slimfit Cạp Tăng Đơ Cao Cấp',
        slug: 'quan-au-slimfit-cap-tang-do',
        description:
          'Chất liệu tuyết mưa chống nhăn cao cấp, cạp điều chỉnh thông minh giúp vừa vặn tối đa. Đường ly sắc nét, tôn dáng chân.',
        base_price: 590000,
        is_featured: 1,
        images: ['/images/garment-trousers.svg'],
        variants: [
          { sku: 'AM-QA01-DE-29', size: '29', color: 'Đen', price: 590000, stock: 10 },
          { sku: 'AM-QA01-DE-30', size: '30', color: 'Đen', price: 590000, stock: 14 },
          { sku: 'AM-QA01-DE-31', size: '31', color: 'Đen', price: 590000, stock: 9 },
          { sku: 'AM-QA01-XA-30', size: '30', color: 'Xám', price: 590000, stock: 12 },
          { sku: 'AM-QA01-XA-32', size: '32', color: 'Xám', price: 590000, stock: 6 },
        ],
      },
      {
        category: 'quan-au-kaki',
        code: 'AM-KK01',
        name: 'Quần Kaki Chinos Co Giãn Kháng Nhăn',
        slug: 'quan-kaki-chinos-co-gian',
        description:
          'Vải kaki cotton pha spandex mềm mại, dễ vận động suốt cả ngày dài. Dễ phối cùng sơ mi lẫn áo polo.',
        base_price: 490000,
        is_featured: 0,
        images: ['/images/garment-chino.svg'],
        variants: [
          { sku: 'AM-KK01-BE-30', size: '30', color: 'Be', price: 490000, stock: 13 },
          { sku: 'AM-KK01-BE-31', size: '31', color: 'Be', price: 490000, stock: 11 },
          { sku: 'AM-KK01-RE-31', size: '31', color: 'Xanh Rêu', price: 490000, stock: 8 },
        ],
      },
      {
        category: 'quan-jeans',
        code: 'AM-JN01',
        name: 'Quần Jeans Selvedge Straight Wash Tự Nhiên',
        slug: 'quan-jeans-selvedge-straight',
        description:
          'Denim 12.5oz dệt chắc chắn, wash màu tự nhiên ít phai, ống đứng hiện đại dễ kết hợp với sneaker hoặc boot.',
        base_price: 650000,
        is_featured: 1,
        images: ['/images/garment-jeans.svg'],
        variants: [
          { sku: 'AM-JN01-NV-29', size: '29', color: 'Xanh Navy', price: 650000, stock: 9 },
          { sku: 'AM-JN01-NV-30', size: '30', color: 'Xanh Navy', price: 650000, stock: 14 },
          { sku: 'AM-JN01-NV-31', size: '31', color: 'Xanh Navy', price: 650000, stock: 7 },
          { sku: 'AM-JN01-DE-32', size: '32', color: 'Đen', price: 650000, stock: 5 },
        ],
      },
      {
        category: 'ao-khoac-blazer',
        code: 'AM-BZ01',
        name: 'Áo Blazer Nam 2 Khuy Hiện Đại',
        slug: 'ao-blazer-nam-2-khuy',
        description:
          'Dựng form vai nhẹ nhàng kiểu Ý, lớp lót lụa thoáng khí. Phù hợp dự tiệc, gặp gỡ đối tác và phong cách Smart Casual.',
        base_price: 1290000,
        is_featured: 1,
        images: ['/images/garment-blazer.svg'],
        variants: [
          { sku: 'AM-BZ01-DE-M', size: 'M', color: 'Đen', price: 1290000, stock: 6 },
          { sku: 'AM-BZ01-DE-L', size: 'L', color: 'Đen', price: 1290000, stock: 8 },
          { sku: 'AM-BZ01-NV-L', size: 'L', color: 'Xanh Navy', price: 1290000, stock: 5 },
          { sku: 'AM-BZ01-XA-XL', size: 'XL', color: 'Xám', price: 1290000, stock: 3 },
        ],
      },
      {
        category: 'ao-khoac-blazer',
        code: 'AM-JK01',
        name: 'Áo Khoác Bomber Harrington Chống Gió',
        slug: 'ao-khoac-bomber-harrington',
        description:
          'Vải kaki gió 2 lớp trượt nước nhẹ, khóa kéo kim loại YKK bền bỉ, túi trong tiện dụng.',
        base_price: 790000,
        is_featured: 0,
        images: ['/images/garment-jacket.svg'],
        variants: [
          { sku: 'AM-JK01-RE-M', size: 'M', color: 'Xanh Rêu', price: 790000, stock: 10 },
          { sku: 'AM-JK01-RE-L', size: 'L', color: 'Xanh Rêu', price: 790000, stock: 7 },
          { sku: 'AM-JK01-DE-L', size: 'L', color: 'Đen', price: 790000, stock: 9 },
        ],
      },
    ];

    const insertProduct = db.prepare(
      `INSERT INTO products (category_id, code, name, slug, description, base_price, status, is_featured)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
    );
    const insertImg = db.prepare('INSERT INTO product_images (product_id, image_url, sort_order) VALUES (?, ?, ?)');
    const insertVar = db.prepare(
      `INSERT INTO product_variants (product_id, sku, size, color, price, stock_quantity, status)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')`
    );

    const firstVariantMap = {};
    for (const p of productsData) {
      const pRes = insertProduct.run(
        catIds[p.category],
        p.code,
        p.name,
        p.slug,
        p.description,
        p.base_price,
        p.is_featured
      );
      const productId = Number(pRes.lastInsertRowid);
      p.images.forEach((url, idx) => insertImg.run(productId, url, idx));
      p.variants.forEach((v, idx) => {
        const vRes = insertVar.run(productId, v.sku, v.size, v.color, v.price, v.stock);
        if (idx === 0) {
          firstVariantMap[p.code] = { productId, variantId: Number(vRes.lastInsertRowid), ...v, name: p.name };
        }
      });
    }

    // 4. Promotions (FR-21)
    const now = new Date();
    const past = new Date(now.getTime() - 7 * 86400000).toISOString();
    const future = new Date(now.getTime() + 90 * 86400000).toISOString();

    db.prepare(
      `INSERT INTO promotions (code, discount_type, discount_value, min_order_amount, max_discount, starts_at, ends_at, usage_limit, used_count, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'ACTIVE')`
    ).run('ANHMEN10', 'PERCENT', 10, 300000, 100000, past, future, 200);

    db.prepare(
      `INSERT INTO promotions (code, discount_type, discount_value, min_order_amount, max_discount, starts_at, ends_at, usage_limit, used_count, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'ACTIVE')`
    ).run('GIAM50K', 'FIXED', 50000, 400000, null, past, future, 100);

    // 5. Sample Orders (1 DELIVERED + 1 PENDING) so Dashboard, Reviews & Order History work immediately
    const addrSnap = JSON.stringify({
      recipient: 'Nguyễn Minh Anh',
      phone: '0909123456',
      address_line: '128 Nguyễn Huệ',
      ward: 'Phường Bến Nghé, Quận 1',
      province: 'TP. Hồ Chí Minh',
    });

    const vShirt = firstVariantMap['AM-SM01'];
    const vTrousers = firstVariantMap['AM-QA01'];
    const vPolo = firstVariantMap['AM-PL01'];

    const ord1Sub = vShirt.price + vTrousers.price;
    const ord1Res = db
      .prepare(
        `INSERT INTO orders (order_code, customer_id, address_snapshot, subtotal, discount, shipping_fee, total, promotion_code, note, status, stock_restored)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'DELIVERED', 0)`
      )
      .run('AM261201-DEMO1', customerId, addrSnap, ord1Sub, 0, 0, ord1Sub, null, 'Giao giờ hành chính');
    const ord1Id = Number(ord1Res.lastInsertRowid);

    db.prepare(
      'INSERT INTO order_items (order_id, variant_id, product_id, product_name, size, color, sku, unit_price, quantity) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)'
    ).run(ord1Id, vShirt.variantId, vShirt.productId, vShirt.name, vShirt.size, vShirt.color, vShirt.sku, vShirt.price);
    db.prepare(
      'INSERT INTO order_items (order_id, variant_id, product_id, product_name, size, color, sku, unit_price, quantity) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)'
    ).run(ord1Id, vTrousers.variantId, vTrousers.productId, vTrousers.name, vTrousers.size, vTrousers.color, vTrousers.sku, vTrousers.price);
    db.prepare("INSERT INTO payments (order_id, method, status, amount, paid_at) VALUES (?, 'COD', 'PAID', ?, datetime('now'))").run(
      ord1Id,
      ord1Sub
    );

    const ord2Sub = vPolo.price;
    const ord2Total = ord2Sub + 30000;
    const ord2Res = db
      .prepare(
        `INSERT INTO orders (order_code, customer_id, address_snapshot, subtotal, discount, shipping_fee, total, promotion_code, note, status, stock_restored)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0)`
      )
      .run('AM261214-DEMO2', customerId, addrSnap, ord2Sub, 0, 30000, ord2Total, null, '');
    const ord2Id = Number(ord2Res.lastInsertRowid);
    db.prepare(
      'INSERT INTO order_items (order_id, variant_id, product_id, product_name, size, color, sku, unit_price, quantity) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)'
    ).run(ord2Id, vPolo.variantId, vPolo.productId, vPolo.name, vPolo.size, vPolo.color, vPolo.sku, vPolo.price);
    db.prepare("INSERT INTO payments (order_id, method, status, amount) VALUES (?, 'COD', 'UNPAID', ?)").run(
      ord2Id,
      ord2Total
    );

    // Sample review on delivered product
    db.prepare('INSERT INTO reviews (customer_id, product_id, rating, comment) VALUES (?, ?, ?, ?)').run(
      customerId,
      vShirt.productId,
      5,
      'Vải Oxford dày dặn, đường may rất chỉn chu, mặc đi làm cực kỳ đứng form.'
    );

    db.prepare('INSERT INTO notifications (customer_id, order_id, title, message) VALUES (?, ?, ?, ?)').run(
      customerId,
      ord1Id,
      'Giao hàng thành công',
      'Đơn hàng AM261201-DEMO1 đã giao thành công. Bạn có thể đánh giá sản phẩm ngay!'
    );

    db.prepare('INSERT INTO audit_logs (user_id, action, details) VALUES (?, ?, ?)').run(
      adminId,
      'SEED_INITIALIZED',
      'Khởi tạo dữ liệu mẫu AnhMen'
    );
  });
}

function seedIfEmpty() {
  const db = getDatabase();
  seedDatabase(db, { force: false });
}

if (require.main === module) {
  const db = getDatabase();
  const force = process.argv.includes('--force');
  seedDatabase(db, { force });
  console.log('Seed completed successfully.');
}

module.exports = { seedDatabase, seedIfEmpty };
