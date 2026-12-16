(function () {
  const {
    formatVnd,
    escapeHtml,
    getToken,
    setSession,
    clearSession,
    getSession,
    apiRequest,
    showToast,
    statusBadge,
    paymentBadge,
  } = window.AnhMenCommon;

  const root = document.getElementById('app-root');
  const modalRoot = document.getElementById('modal-root');

  // The API remains the source of truth. Existing project assets are used
  // only when the seeded record still points to a generic SVG mockup.
  const LOCAL_PRODUCT_IMAGES = {
    'AM-SM01': '/images/products/images-1766071465371-924310838.jpg',
    'AM-SM02': '/images/products/images-1766071511502-644876410.jpg',
    'AM-PL01': '/images/products/images-1766071301810-921956285.jpg',
    'AM-TH01': '/images/products/images-1766071255895-326488498.jpg',
    'AM-JN01': '/images/products/images-1766071766966-817907117.jpg',
  };

  function isGenericProductImage(url) {
    return !url || url.includes('/images/garment-');
  }

  function productImages(product) {
    const apiImages = (product.images || []).filter((image) => image && image.image_url);
    const localImage = LOCAL_PRODUCT_IMAGES[product.code];
    if (localImage && (apiImages.length === 0 || apiImages.every((image) => isGenericProductImage(image.image_url)))) {
      return [{ image_url: localImage }];
    }
    return apiImages.length > 0 ? apiImages : [{ image_url: '/images/garment-shirt.svg' }];
  }

  function productThumbnail(product) {
    return productImages(product)[0].image_url;
  }

  const state = {
    user: null,
    customer: null,
    categories: [],
    cart: { items: [], subtotal: 0, total_quantity: 0 },
    unreadNotifs: 0,
    wishlistIds: new Set(),
    catalogFilter: {
      q: '',
      category: '',
      minPrice: '',
      maxPrice: '',
      size: '',
      color: '',
      sort: 'newest',
      page: 1,
    },
  };

  function isCustomerLoggedIn() {
    return Boolean(getToken() && state.user && state.user.role === 'CUSTOMER');
  }

  function updateHeader() {
    const authSlot = document.getElementById('auth-nav-slot');
    const cartBadge = document.getElementById('cart-badge');
    const notifBtn = document.getElementById('btn-notif');
    const notifBadge = document.getElementById('notif-badge');

    cartBadge.textContent = String(state.cart.total_quantity || 0);

    if (state.user) {
      if (state.user.role === 'ADMIN') {
        notifBtn.style.display = 'none';
        authSlot.innerHTML = `
          <a href="/admin" class="icon-btn" style="background:#fef3c7;border-color:#f59e0b;">Admin Portal</a>
          <button id="btn-logout" class="icon-btn">Đăng xuất</button>
        `;
      } else {
        notifBtn.style.display = 'inline-flex';
        notifBadge.style.display = state.unreadNotifs > 0 ? 'inline-block' : 'none';
        notifBadge.textContent = String(state.unreadNotifs);
        const displayName = state.customer ? state.customer.full_name.split(' ').slice(-1)[0] : 'Tài khoản';
        authSlot.innerHTML = `
          <a href="#/account" class="icon-btn">👤 ${escapeHtml(displayName)}</a>
          <button id="btn-logout" class="icon-btn">Thoát</button>
        `;
      }
      document.getElementById('btn-logout')?.addEventListener('click', handleLogout);
    } else {
      notifBtn.style.display = 'none';
      authSlot.innerHTML = `<a href="#/login" class="btn btn-primary btn-sm">Đăng nhập</a>`;
    }
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch (_) {
      // ignore if token already expired
    }
    clearSession();
    state.user = null;
    state.customer = null;
    state.cart = { items: [], subtotal: 0, total_quantity: 0 };
    state.unreadNotifs = 0;
    state.wishlistIds = new Set();
    updateHeader();
    showToast('Đã đăng xuất an toàn', 'success');
    location.hash = '#/';
  }

  async function refreshSessionAndCart() {
    const token = getToken();
    if (token) {
      try {
        const me = await apiRequest('/api/auth/me');
        state.user = me.user;
        state.customer = me.customer;
        setSession(token, me.user, me.customer);
        if (me.user.role === 'CUSTOMER') {
          const [cartData, notifData, wishData] = await Promise.all([
            apiRequest('/api/cart'),
            apiRequest('/api/notifications'),
            apiRequest('/api/wishlist'),
          ]);
          state.cart = cartData;
          state.unreadNotifs = notifData.unread_count || 0;
          state.wishlistIds = new Set((wishData.items || []).map((i) => i.id));
        }
      } catch (_) {
        clearSession();
        state.user = null;
        state.customer = null;
      }
    } else {
      const saved = getSession();
      if (saved && !token) clearSession();
    }

    try {
      const catData = await apiRequest('/api/categories');
      state.categories = catData.categories || [];
    } catch (_) {
      state.categories = [];
    }
    updateHeader();
  }

  function stockBadgeHtml(p) {
    if (p.total_stock <= 0 || p.stock_status === 'OUT_OF_STOCK') {
      return '<span class="product-badge badge-out">Hết hàng</span>';
    }
    if (p.total_stock <= 5 || p.stock_status === 'LOW_STOCK') {
      return '<span class="product-badge badge-low">Sắp hết</span>';
    }
    return '<span class="product-badge badge-in">Còn hàng</span>';
  }

  function renderProductCard(p) {
    const thumb = isGenericProductImage(p.thumbnail) ? productThumbnail(p) : p.thumbnail;
    const priceText =
      p.max_price && p.max_price > p.min_price
        ? `${formatVnd(p.min_price)} - ${formatVnd(p.max_price)}`
        : formatVnd(p.min_price ?? p.base_price);
    return `
      <article class="product-card">
        <a href="#/product/${p.id}" class="product-thumb">
          <img src="${escapeHtml(thumb)}" alt="${escapeHtml(p.name)}" loading="lazy" />
          ${stockBadgeHtml(p)}
        </a>
        <div class="product-body">
          <div class="product-meta">
            <span>${escapeHtml(p.category_name || '')}</span>
            <span>${escapeHtml(p.code || '')}</span>
          </div>
          <a href="#/product/${p.id}" class="product-title">${escapeHtml(p.name)}</a>
          <div class="product-variants-preview">
            <span>Size: ${escapeHtml((p.sizes || []).join(', ') || '—')}</span>
          </div>
          <div class="product-price">${priceText}</div>
        </div>
      </article>
    `;
  }

  // ==================== HOME VIEW (UI-01) ====================
  async function renderHome() {
    root.innerHTML = `
      <section class="hero">
        <div class="container hero-grid">
          <div>
            <span class="hero-eyebrow">BST Thu Đông & Smart Casual 2026</span>
            <h1>Phong Thái Lịch Lãm Cho Đàn Ông Việt</h1>
            <p>
              Thiết kế tối giản, chất liệu Oxford, Pique và Denim chọn lọc. Phom dáng chuẩn mực cho công sở đến dạo phố.
            </p>
            <div class="hero-cta">
              <a href="#/products" class="btn btn-accent">Khám phá sản phẩm</a>
              <a href="#/size-guide" class="btn btn-outline" style="background:rgba(255,255,255,0.1);color:#fff;border-color:rgba(255,255,255,0.3);">Bảng size chuẩn</a>
            </div>
          </div>
          <div class="hero-card">
            <div class="hero-stats">
              <div class="hero-stat-item">
                <strong>COD 100%</strong>
                <span>Kiểm tra hàng trước khi thanh toán</span>
              </div>
              <div class="hero-stat-item">
                <strong>Freeship</strong>
                <span>Đơn hàng từ 500.000đ toàn quốc</span>
              </div>
              <div class="hero-stat-item">
                <strong>ANHMEN10</strong>
                <span>Giảm ngay 10% (tối đa 100k)</span>
              </div>
              <div class="hero-stat-item">
                <strong>Đổi size</strong>
                <span>Hỗ trợ linh hoạt trong 7 ngày</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div class="container">
        <section class="section">
          <div class="section-header">
            <div>
              <h2 class="section-title">Danh mục nổi bật</h2>
              <p class="section-subtitle">Chọn nhanh dòng trang phục phù hợp nhu cầu của bạn</p>
            </div>
            <a href="#/products" class="btn btn-outline btn-sm">Xem tất cả →</a>
          </div>
          <div class="category-pills">
            ${state.categories
              .map(
                (c) => `
              <a href="#/products?category=${escapeHtml(c.slug)}" class="pill-btn">
                ${escapeHtml(c.name)} (${c.product_count})
              </a>
            `
              )
              .join('')}
          </div>
        </section>

        <section class="section">
          <div class="section-header">
            <div>
              <h2 class="section-title">Sản phẩm nổi bật</h2>
              <p class="section-subtitle">Những thiết kế được khách hàng AnhMen yêu thích nhất</p>
            </div>
          </div>
          <div id="featured-grid" class="product-grid">
            <div class="card">Đang tải sản phẩm...</div>
          </div>
        </section>
      </div>
    `;

    try {
      const data = await apiRequest('/api/products?featured=true&limit=8');
      const grid = document.getElementById('featured-grid');
      if (!grid) return;
      const list = data.products || [];
      grid.innerHTML =
        list.length > 0
          ? list.map(renderProductCard).join('')
          : '<div class="card">Chưa có sản phẩm nổi bật.</div>';
    } catch (err) {
      const grid = document.getElementById('featured-grid');
      if (grid) grid.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    }
  }

  // ==================== CATALOG VIEW (UI-02, FR-03..05) ====================
  async function renderCatalog(queryParams) {
    if (queryParams.get('category') !== null) {
      state.catalogFilter.category = queryParams.get('category') || '';
      state.catalogFilter.page = 1;
    }
    if (queryParams.get('q') !== null) {
      state.catalogFilter.q = queryParams.get('q') || '';
      state.catalogFilter.page = 1;
    }

    const f = state.catalogFilter;
    root.innerHTML = `
      <div class="container" style="padding-top:28px;">
        <div class="section-header">
          <div>
            <h1 class="section-title">Bộ sưu tập AnhMen</h1>
            <p class="section-subtitle">Tìm kiếm, lọc theo danh mục, kích cỡ, màu sắc và khoảng giá</p>
          </div>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <select id="filter-sort" class="form-control" style="width:auto;">
              <option value="newest" ${f.sort === 'newest' ? 'selected' : ''}>Mới nhất</option>
              <option value="price_asc" ${f.sort === 'price_asc' ? 'selected' : ''}>Giá: Thấp đến Cao</option>
              <option value="price_desc" ${f.sort === 'price_desc' ? 'selected' : ''}>Giá: Cao đến Thấp</option>
            </select>
          </div>
        </div>

        <div class="catalog-layout">
          <aside class="card filter-panel">
            <form id="filter-form">
              <div class="filter-group">
                <label class="group-label" for="filter-q">Tìm kiếm (tên / mã SP / SKU)</label>
                <input id="filter-q" class="form-control" type="text" placeholder="Ví dụ: Oxford, AM-SM01..." value="${escapeHtml(f.q)}" />
              </div>

              <div class="filter-group">
                <label class="group-label" for="filter-cat">Danh mục</label>
                <select id="filter-cat" class="form-control">
                  <option value="">Tất cả danh mục</option>
                  ${state.categories
                    .map(
                      (c) =>
                        `<option value="${escapeHtml(c.slug)}" ${f.category === c.slug || String(f.category) === String(c.id) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>

              <div class="filter-group">
                <label class="group-label">Khoảng giá (VNĐ)</label>
                <div class="form-row">
                  <input id="filter-min" class="form-control" type="number" min="0" step="10000" placeholder="Từ" value="${escapeHtml(f.minPrice)}" />
                  <input id="filter-max" class="form-control" type="number" min="0" step="10000" placeholder="Đến" value="${escapeHtml(f.maxPrice)}" />
                </div>
              </div>

              <div class="filter-group">
                <label class="group-label">Kích cỡ (Size)</label>
                <div id="filter-sizes" class="chip-group"></div>
              </div>

              <div class="filter-group">
                <label class="group-label">Màu sắc</label>
                <div id="filter-colors" class="chip-group"></div>
              </div>

              <div style="display:flex;gap:8px;margin-top:12px;">
                <button type="submit" class="btn btn-primary btn-sm" style="flex:1;">Áp dụng</button>
                <button type="button" id="filter-reset" class="btn btn-outline btn-sm">Xóa lọc</button>
              </div>
            </form>
          </aside>

          <div>
            <div id="catalog-status" style="margin-bottom:12px;color:var(--ink-muted);font-size:0.9rem;"></div>
            <div id="catalog-grid" class="product-grid">
              <div class="card">Đang tải danh sách sản phẩm...</div>
            </div>
            <div id="catalog-pagination" class="pagination"></div>
          </div>
        </div>
      </div>
    `;

    async function loadCatalog() {
      const params = new URLSearchParams();
      if (state.catalogFilter.q) params.set('q', state.catalogFilter.q);
      if (state.catalogFilter.category) params.set('category', state.catalogFilter.category);
      if (state.catalogFilter.minPrice) params.set('minPrice', state.catalogFilter.minPrice);
      if (state.catalogFilter.maxPrice) params.set('maxPrice', state.catalogFilter.maxPrice);
      if (state.catalogFilter.size) params.set('size', state.catalogFilter.size);
      if (state.catalogFilter.color) params.set('color', state.catalogFilter.color);
      params.set('sort', state.catalogFilter.sort);
      params.set('page', String(state.catalogFilter.page));
      params.set('limit', '8');

      const grid = document.getElementById('catalog-grid');
      const statusEl = document.getElementById('catalog-status');
      const pagEl = document.getElementById('catalog-pagination');

      try {
        const data = await apiRequest(`/api/products?${params.toString()}`);
        const sizesEl = document.getElementById('filter-sizes');
        const colorsEl = document.getElementById('filter-colors');

        if (sizesEl && data.filters) {
          sizesEl.innerHTML = (data.filters.sizes || [])
            .map(
              (sz) =>
                `<button type="button" class="chip ${state.catalogFilter.size === sz ? 'selected' : ''}" data-size="${escapeHtml(sz)}">${escapeHtml(sz)}</button>`
            )
            .join('');
          sizesEl.querySelectorAll('[data-size]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const val = btn.getAttribute('data-size');
              state.catalogFilter.size = state.catalogFilter.size === val ? '' : val;
              state.catalogFilter.page = 1;
              loadCatalog();
            });
          });
        }

        if (colorsEl && data.filters) {
          colorsEl.innerHTML = (data.filters.colors || [])
            .map(
              (cl) =>
                `<button type="button" class="chip ${state.catalogFilter.color === cl ? 'selected' : ''}" data-color="${escapeHtml(cl)}">${escapeHtml(cl)}</button>`
            )
            .join('');
          colorsEl.querySelectorAll('[data-color]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const val = btn.getAttribute('data-color');
              state.catalogFilter.color = state.catalogFilter.color === val ? '' : val;
              state.catalogFilter.page = 1;
              loadCatalog();
            });
          });
        }

        const list = data.products || [];
        const pag = data.pagination || { page: 1, total: 0, total_pages: 1 };
        if (statusEl) {
          statusEl.textContent = `Hiển thị ${list.length} / ${pag.total} sản phẩm`;
        }
        if (grid) {
          grid.innerHTML =
            list.length > 0
              ? list.map(renderProductCard).join('')
              : `<div class="card" style="grid-column:1/-1;text-align:center;padding:40px;">
                   <p style="margin:0 0 12px;font-weight:600;">Không tìm thấy sản phẩm phù hợp với bộ lọc hiện tại.</p>
                   <button id="empty-reset-btn" class="btn btn-outline btn-sm">Đặt lại bộ lọc</button>
                 </div>`;
          document.getElementById('empty-reset-btn')?.addEventListener('click', resetFilters);
        }

        if (pagEl) {
          let html = '';
          for (let p = 1; p <= pag.total_pages; p++) {
            html += `<button class="chip ${p === pag.page ? 'selected' : ''}" data-page="${p}">${p}</button>`;
          }
          pagEl.innerHTML = pag.total_pages > 1 ? html : '';
          pagEl.querySelectorAll('[data-page]').forEach((btn) => {
            btn.addEventListener('click', () => {
              state.catalogFilter.page = Number(btn.getAttribute('data-page'));
              loadCatalog();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            });
          });
        }
      } catch (err) {
        if (grid) grid.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      }
    }

    function resetFilters() {
      state.catalogFilter = {
        q: '',
        category: '',
        minPrice: '',
        maxPrice: '',
        size: '',
        color: '',
        sort: 'newest',
        page: 1,
      };
      renderCatalog(new URLSearchParams());
    }

    document.getElementById('filter-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      state.catalogFilter.q = document.getElementById('filter-q').value.trim();
      state.catalogFilter.category = document.getElementById('filter-cat').value;
      state.catalogFilter.minPrice = document.getElementById('filter-min').value;
      state.catalogFilter.maxPrice = document.getElementById('filter-max').value;
      state.catalogFilter.page = 1;
      loadCatalog();
    });

    document.getElementById('filter-sort')?.addEventListener('change', (e) => {
      state.catalogFilter.sort = e.target.value;
      state.catalogFilter.page = 1;
      loadCatalog();
    });

    document.getElementById('filter-reset')?.addEventListener('click', resetFilters);

    loadCatalog();
  }

  // ==================== PRODUCT DETAIL VIEW (UI-03, UI-04, FR-06, FR-07, FR-22, FR-25) ====================
  async function renderProductDetail(productId) {
    root.innerHTML = '<div class="container" style="padding-top:32px;"><div class="card">Đang tải chi tiết sản phẩm...</div></div>';
    try {
      const data = await apiRequest(`/api/products/${encodeURIComponent(productId)}`);
      const p = data.product;
      const images = productImages(p);
      const variants = p.variants || [];
      const colors = [...new Set(variants.map((v) => v.color))];
      const sizes = [...new Set(variants.map((v) => v.size))];

      // Prefer first in-stock variant as initial selection
      const defaultVar = variants.find((v) => v.stock_quantity > 0) || variants[0] || null;
      let selectedColor = defaultVar ? defaultVar.color : '';
      let selectedSize = defaultVar ? defaultVar.size : '';
      let mainImg = images[0].image_url;

      const isWishlisted = state.wishlistIds.has(p.id);

      root.innerHTML = `
        <div class="container" style="padding-top:28px;">
          <div style="margin-bottom:16px;font-size:0.88rem;color:var(--ink-muted);">
            <a href="#/">Trang chủ</a> / <a href="#/products?category=${escapeHtml(p.category_slug)}">${escapeHtml(p.category_name)}</a> / <span>${escapeHtml(p.name)}</span>
          </div>

          <div class="detail-grid">
            <div>
              <div class="gallery-main">
                <img id="detail-main-img" src="${escapeHtml(mainImg)}" alt="${escapeHtml(p.name)}" />
              </div>
              ${
                images.length > 1
                  ? `<div class="gallery-thumbs">
                      ${images
                        .map(
                          (img, idx) =>
                            `<div class="gallery-thumb ${idx === 0 ? 'active' : ''}" data-img="${escapeHtml(img.image_url)}">
                               <img src="${escapeHtml(img.image_url)}" alt="" />
                             </div>`
                        )
                        .join('')}
                     </div>`
                  : ''
              }
            </div>

            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;">
                <span style="font-size:0.82rem;color:var(--ink-muted);">Mã SP: ${escapeHtml(p.code)} • ${escapeHtml(p.category_name)}</span>
                <button id="btn-wishlist" class="btn btn-outline btn-sm">${isWishlisted ? '♥ Đã thích' : '♡ Yêu thích'}</button>
              </div>
              <h1 style="margin:0 0 8px;font-size:1.65rem;">${escapeHtml(p.name)}</h1>
              <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
                <strong id="detail-price" style="font-size:1.45rem;color:var(--accent);">${formatVnd(defaultVar ? defaultVar.price : p.base_price)}</strong>
                <span style="font-size:0.88rem;color:var(--ink-muted);">★ ${p.rating_summary.average || '—'} (${p.rating_summary.count} đánh giá)</span>
              </div>

              <p style="color:var(--ink-muted);margin-bottom:20px;">${escapeHtml(p.description)}</p>

              <div class="form-group">
                <label>Màu sắc: <strong id="lbl-color">${escapeHtml(selectedColor)}</strong></label>
                <div id="color-options" class="chip-group"></div>
              </div>

              <div class="form-group">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                  <label style="margin:0;">Kích cỡ (Size): <strong id="lbl-size">${escapeHtml(selectedSize)}</strong></label>
                  <a href="#/size-guide" style="font-size:0.82rem;color:var(--accent);text-decoration:underline;">Xem bảng size chuẩn</a>
                </div>
                <div id="size-options" class="chip-group"></div>
              </div>

              <div id="variant-stock-box" style="margin:14px 0;"></div>

              <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-top:16px;">
                <div class="qty-control">
                  <button type="button" id="qty-minus">-</button>
                  <input id="detail-qty" type="number" min="1" value="1" />
                  <button type="button" id="qty-plus">+</button>
                </div>
                <button id="btn-add-cart" class="btn btn-primary" style="flex:1;min-width:200px;">Thêm vào giỏ hàng</button>
              </div>

              <div id="detail-inline-alert" style="margin-top:12px;"></div>

              <div style="margin-top:22px;padding-top:16px;border-top:1px solid var(--border);font-size:0.86rem;color:var(--ink-muted);">
                <div>✓ Giao hàng nhanh toàn quốc • Thanh toán COD khi nhận hàng</div>
                <div>✓ Hỗ trợ đổi size trong 7 ngày nếu sản phẩm còn nguyên tem mác</div>
              </div>
            </div>
          </div>

          <!-- Size chart quick table (UI-03) -->
          <section class="section" style="margin-top:32px;">
            <div class="card">
              <h3 style="margin-top:0;">Bảng quy đổi kích cỡ AnhMen (Tham khảo)</h3>
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr><th>Size Áo</th><th>Size Quần</th><th>Chiều cao</th><th>Cân nặng</th></tr>
                  </thead>
                  <tbody>
                    <tr><td>S</td><td>29</td><td>1m62 – 1m68</td><td>52 – 60 kg</td></tr>
                    <tr><td>M</td><td>30</td><td>1m68 – 1m74</td><td>60 – 68 kg</td></tr>
                    <tr><td>L</td><td>31</td><td>1m74 – 1m80</td><td>68 – 76 kg</td></tr>
                    <tr><td>XL</td><td>32</td><td>1m78 – 1m86</td><td>76 – 85 kg</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <!-- Reviews Section (FR-22) -->
          <section class="section">
            <div class="card">
              <h3 style="margin-top:0;">Đánh giá từ khách hàng (${p.reviews.length})</h3>
              <div id="review-form-box" style="margin-bottom:18px;"></div>
              <div id="reviews-list">
                ${
                  p.reviews.length > 0
                    ? p.reviews
                        .map(
                          (r) => `
                        <div style="padding:12px 0;border-bottom:1px solid var(--border);">
                          <div style="display:flex;justify-content:space-between;font-size:0.88rem;">
                            <strong>${escapeHtml(r.customer_name)}</strong>
                            <span style="color:#d97706;">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span>
                          </div>
                          <p style="margin:6px 0 4px;">${escapeHtml(r.comment || 'Khách hàng không để lại nhận xét.')}</p>
                          <small style="color:var(--ink-muted);">${escapeHtml(r.created_at)}</small>
                        </div>`
                        )
                        .join('')
                    : '<p style="color:var(--ink-muted);">Chưa có đánh giá nào cho sản phẩm này.</p>'
                }
              </div>
            </div>
          </section>
        </div>
      `;

      // Thumbnail switching
      document.querySelectorAll('.gallery-thumb').forEach((el) => {
        el.addEventListener('click', () => {
          document.querySelectorAll('.gallery-thumb').forEach((t) => t.classList.remove('active'));
          el.classList.add('active');
          document.getElementById('detail-main-img').src = el.getAttribute('data-img');
        });
      });

      function getCurrentVariant() {
        return variants.find((v) => v.color === selectedColor && v.size === selectedSize) || null;
      }

      function renderVariantSelectors() {
        const colorEl = document.getElementById('color-options');
        const sizeEl = document.getElementById('size-options');
        const stockBox = document.getElementById('variant-stock-box');
        const priceEl = document.getElementById('detail-price');
        const addBtn = document.getElementById('btn-add-cart');
        const qtyInput = document.getElementById('detail-qty');
        const alertEl = document.getElementById('detail-inline-alert');

        document.getElementById('lbl-color').textContent = selectedColor || '—';
        document.getElementById('lbl-size').textContent = selectedSize || '—';

        colorEl.innerHTML = colors
          .map(
            (cl) =>
              `<button type="button" class="chip ${cl === selectedColor ? 'selected' : ''}" data-c="${escapeHtml(cl)}">${escapeHtml(cl)}</button>`
          )
          .join('');

        sizeEl.innerHTML = sizes
          .map((sz) => {
            const match = variants.find((v) => v.color === selectedColor && v.size === sz);
            const noMatch = !match;
            const outOfStock = match && match.stock_quantity <= 0;
            return `<button type="button" class="chip ${sz === selectedSize ? 'selected' : ''}" ${noMatch ? 'disabled' : ''} data-s="${escapeHtml(sz)}">${escapeHtml(sz)}${outOfStock ? ' (Hết)' : ''}</button>`;
          })
          .join('');

        colorEl.querySelectorAll('[data-c]').forEach((btn) => {
          btn.addEventListener('click', () => {
            selectedColor = btn.getAttribute('data-c');
            const sameSize = variants.find((v) => v.color === selectedColor && v.size === selectedSize);
            if (!sameSize) {
              const firstAvail = variants.find((v) => v.color === selectedColor);
              selectedSize = firstAvail ? firstAvail.size : '';
            }
            renderVariantSelectors();
          });
        });

        sizeEl.querySelectorAll('[data-s]').forEach((btn) => {
          btn.addEventListener('click', () => {
            selectedSize = btn.getAttribute('data-s');
            renderVariantSelectors();
          });
        });

        const current = getCurrentVariant();
        alertEl.innerHTML = '';

        if (!current) {
          stockBox.innerHTML =
            '<div class="alert alert-warning">Vui lòng chọn tổ hợp màu sắc và kích cỡ hợp lệ.</div>';
          addBtn.disabled = true;
          return;
        }

        priceEl.textContent = formatVnd(current.price);
        if (current.stock_quantity <= 0) {
          stockBox.innerHTML = `<div class="alert alert-error">Biến thể <strong>${escapeHtml(current.color)} / Size ${escapeHtml(current.size)}</strong> (SKU: ${escapeHtml(current.sku)}) hiện đã hết hàng. Vui lòng chọn size hoặc màu khác.</div>`;
          addBtn.disabled = true;
          addBtn.textContent = 'Hết hàng';
        } else {
          stockBox.innerHTML = `<div style="font-size:0.9rem;color:var(--success);font-weight:600;">✓ Còn ${current.stock_quantity} sản phẩm khả dụng (SKU: ${escapeHtml(current.sku)})</div>`;
          addBtn.disabled = false;
          addBtn.textContent = 'Thêm vào giỏ hàng';
          const qtyVal = parseInt(qtyInput.value, 10) || 1;
          if (qtyVal > current.stock_quantity) {
            alertEl.innerHTML = `<div class="alert alert-warning">Số lượng bạn nhập (${qtyVal}) vượt quá tồn kho khả dụng (${current.stock_quantity}).</div>`;
          }
        }
      }

      renderVariantSelectors();

      const qtyInput = document.getElementById('detail-qty');
      document.getElementById('qty-minus').addEventListener('click', () => {
        const v = Math.max(1, (parseInt(qtyInput.value, 10) || 1) - 1);
        qtyInput.value = String(v);
        renderVariantSelectors();
      });
      document.getElementById('qty-plus').addEventListener('click', () => {
        const current = getCurrentVariant();
        const next = (parseInt(qtyInput.value, 10) || 1) + 1;
        qtyInput.value = String(next);
        if (current && next > current.stock_quantity) {
          showToast(`Chỉ còn ${current.stock_quantity} sản phẩm trong kho`, 'error');
        }
        renderVariantSelectors();
      });
      qtyInput.addEventListener('input', renderVariantSelectors);

      document.getElementById('btn-add-cart').addEventListener('click', async () => {
        const current = getCurrentVariant();
        const alertEl = document.getElementById('detail-inline-alert');
        if (!current) {
          alertEl.innerHTML = '<div class="alert alert-warning">Vui lòng chọn màu và size trước khi thêm giỏ hàng.</div>';
          return;
        }
        const qty = parseInt(qtyInput.value, 10);
        if (!Number.isInteger(qty) || qty <= 0) {
          alertEl.innerHTML = '<div class="alert alert-error">Số lượng phải là số nguyên dương.</div>';
          return;
        }
        if (qty > current.stock_quantity) {
          alertEl.innerHTML = `<div class="alert alert-error">Không thể thêm: số lượng (${qty}) vượt quá tồn kho khả dụng (${current.stock_quantity}).</div>`;
          return;
        }
        if (!isCustomerLoggedIn()) {
          showToast('Vui lòng đăng nhập tài khoản khách hàng để thêm vào giỏ', 'info');
          location.hash = `#/login?next=${encodeURIComponent(`#/product/${p.id}`)}`;
          return;
        }
        try {
          const res = await apiRequest('/api/cart/items', {
            method: 'POST',
            body: { variant_id: current.id, quantity: qty },
          });
          state.cart = res;
          updateHeader();
          showToast('Đã thêm vào giỏ hàng!', 'success');
          alertEl.innerHTML = '<div class="alert alert-success">Đã thêm vào giỏ hàng. <a href="#/cart" style="text-decoration:underline;font-weight:700;">Xem giỏ hàng →</a></div>';
        } catch (err) {
          alertEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
          showToast(err.message, 'error');
        }
      });

      document.getElementById('btn-wishlist').addEventListener('click', async () => {
        if (!isCustomerLoggedIn()) {
          location.hash = '#/login';
          return;
        }
        try {
          if (state.wishlistIds.has(p.id)) {
            await apiRequest(`/api/wishlist/${p.id}`, { method: 'DELETE' });
            state.wishlistIds.delete(p.id);
            document.getElementById('btn-wishlist').textContent = '♡ Yêu thích';
            showToast('Đã bỏ khỏi danh sách yêu thích', 'info');
          } else {
            await apiRequest(`/api/wishlist/${p.id}`, { method: 'POST' });
            state.wishlistIds.add(p.id);
            document.getElementById('btn-wishlist').textContent = '♥ Đã thích';
            showToast('Đã lưu vào danh sách yêu thích', 'success');
          }
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      // Review form for logged-in customers
      const reviewFormBox = document.getElementById('review-form-box');
      if (isCustomerLoggedIn()) {
        reviewFormBox.innerHTML = `
          <form id="review-form" style="background:var(--surface-alt);padding:14px;border-radius:var(--radius-sm);">
            <div style="font-weight:600;margin-bottom:8px;">Viết đánh giá của bạn (áp dụng cho khách đã nhận hàng)</div>
            <div class="form-row">
              <div class="form-group">
                <label for="rev-rating">Số sao</label>
                <select id="rev-rating" class="form-control">
                  <option value="5">5 sao — Tuyệt vời</option>
                  <option value="4">4 sao — Rất tốt</option>
                  <option value="3">3 sao — Bình thường</option>
                  <option value="2">2 sao — Chưa ưng ý</option>
                  <option value="1">1 sao — Không hài lòng</option>
                </select>
              </div>
              <div class="form-group">
                <label for="rev-comment">Nhận xét</label>
                <input id="rev-comment" class="form-control" type="text" placeholder="Chất liệu, phom dáng..." />
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-sm">Gửi đánh giá</button>
          </form>
        `;
        document.getElementById('review-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await apiRequest(`/api/products/${p.id}/reviews`, {
              method: 'POST',
              body: {
                rating: Number(document.getElementById('rev-rating').value),
                comment: document.getElementById('rev-comment').value,
              },
            });
            showToast('Cảm ơn bạn đã đánh giá sản phẩm!', 'success');
            renderProductDetail(p.id);
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }
    } catch (err) {
      root.innerHTML = `<div class="container" style="padding-top:32px;"><div class="alert alert-error">${escapeHtml(err.message)}</div></div>`;
    }
  }

  // ==================== CART VIEW (UI-05, FR-08) ====================
  async function renderCart() {
    if (!isCustomerLoggedIn()) {
      root.innerHTML = `
        <div class="container" style="padding-top:36px;">
          <div class="card" style="max-width:520px;margin:0 auto;text-align:center;">
            <h2>Giỏ hàng của bạn</h2>
            <p style="color:var(--ink-muted);">Vui lòng đăng nhập tài khoản khách hàng để xem và quản lý giỏ hàng.</p>
            <a href="#/login?next=${encodeURIComponent('#/cart')}" class="btn btn-primary">Đăng nhập ngay</a>
          </div>
        </div>`;
      return;
    }

    try {
      state.cart = await apiRequest('/api/cart');
      updateHeader();
    } catch (err) {
      root.innerHTML = `<div class="container" style="padding-top:32px;"><div class="alert alert-error">${escapeHtml(err.message)}</div></div>`;
      return;
    }

    const items = state.cart.items || [];
    const subtotal = state.cart.subtotal || 0;
    const freeShipRemaining = Math.max(0, 500000 - subtotal);

    root.innerHTML = `
      <div class="container" style="padding-top:28px;">
        <h1 class="section-title" style="margin-bottom:20px;">Giỏ hàng (${state.cart.total_quantity || 0} sản phẩm)</h1>
        ${
          items.length === 0
            ? `<div class="card" style="text-align:center;padding:48px;">
                 <p style="font-size:1.05rem;color:var(--ink-muted);margin-bottom:16px;">Giỏ hàng của bạn đang trống.</p>
                 <a href="#/products" class="btn btn-primary">Tiếp tục mua sắm</a>
               </div>`
            : `<div class="split-layout">
                 <div class="card">
                   ${items
                     .map(
                       (item) => `
                     <div style="display:flex;gap:14px;padding:14px 0;border-bottom:1px solid var(--border);align-items:center;flex-wrap:wrap;">
                       <img src="${escapeHtml(item.thumbnail || '/images/garment-shirt.svg')}" alt="" style="width:72px;height:88px;object-fit:cover;border-radius:8px;border:1px solid var(--border);" />
                       <div style="flex:1;min-width:180px;">
                         <a href="#/product/${item.product_id}" style="font-weight:700;">${escapeHtml(item.product_name)}</a>
                         <div style="font-size:0.85rem;color:var(--ink-muted);margin:3px 0;">
                           Màu: <strong>${escapeHtml(item.color)}</strong> • Size: <strong>${escapeHtml(item.size)}</strong> • SKU: ${escapeHtml(item.sku)}
                         </div>
                         <div style="font-weight:600;color:var(--accent);">${formatVnd(item.unit_price)}</div>
                         ${
                           item.exceeds_stock
                             ? `<div class="form-error">Số lượng vượt quá tồn kho (${item.stock_quantity})</div>`
                             : `<small style="color:var(--ink-muted);">Tồn kho: ${item.stock_quantity}</small>`
                         }
                       </div>
                       <div class="qty-control">
                         <button type="button" data-cart-dec="${item.id}" data-qty="${item.quantity}">-</button>
                         <input type="number" min="1" value="${item.quantity}" data-cart-input="${item.id}" />
                         <button type="button" data-cart-inc="${item.id}" data-qty="${item.quantity}">+</button>
                       </div>
                       <div style="min-width:110px;text-align:right;font-weight:700;">${formatVnd(item.line_total)}</div>
                       <button type="button" class="btn btn-outline btn-sm" data-cart-del="${item.id}">Xóa</button>
                     </div>`
                     )
                     .join('')}
                 </div>

                 <div class="card">
                   <h3 style="margin-top:0;">Tóm tắt đơn hàng</h3>
                   <div class="alert ${freeShipRemaining === 0 ? 'alert-success' : 'alert-info'}">
                     ${
                       freeShipRemaining === 0
                         ? '✓ Đơn hàng của bạn được <strong>Miễn phí vận chuyển</strong>!'
                         : `Mua thêm <strong>${formatVnd(freeShipRemaining)}</strong> để được miễn phí vận chuyển.`
                     }
                   </div>
                   <div class="summary-line">
                     <span>Tạm tính</span>
                     <strong>${formatVnd(subtotal)}</strong>
                   </div>
                   <div class="summary-line">
                     <span>Phí vận chuyển dự kiến</span>
                     <span>${subtotal >= 500000 ? 'Miễn phí' : formatVnd(30000)}</span>
                   </div>
                   <div class="summary-line summary-total">
                     <span>Ước tính</span>
                     <span>${formatVnd(subtotal + (subtotal >= 500000 ? 0 : 30000))}</span>
                   </div>
                   <a href="#/checkout" class="btn btn-primary btn-block" style="margin-top:16px;">Tiến hành đặt hàng</a>
                   <a href="#/products" class="btn btn-outline btn-block" style="margin-top:8px;">Mua thêm sản phẩm</a>
                 </div>
               </div>`
        }
      </div>
    `;

    async function updateQty(itemId, newQty) {
      if (newQty <= 0) {
        showToast('Số lượng phải lớn hơn 0', 'error');
        return;
      }
      try {
        state.cart = await apiRequest(`/api/cart/items/${itemId}`, {
          method: 'PATCH',
          body: { quantity: newQty },
        });
        renderCart();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    document.querySelectorAll('[data-cart-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-cart-dec'));
        const cur = Number(btn.getAttribute('data-qty'));
        if (cur > 1) updateQty(id, cur - 1);
      });
    });
    document.querySelectorAll('[data-cart-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-cart-inc'));
        const cur = Number(btn.getAttribute('data-qty'));
        updateQty(id, cur + 1);
      });
    });
    document.querySelectorAll('[data-cart-input]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const id = Number(inp.getAttribute('data-cart-input'));
        updateQty(id, parseInt(inp.value, 10));
      });
    });
    document.querySelectorAll('[data-cart-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-cart-del'));
        try {
          state.cart = await apiRequest(`/api/cart/items/${id}`, { method: 'DELETE' });
          showToast('Đã xóa sản phẩm khỏi giỏ', 'success');
          renderCart();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  // ==================== CHECKOUT VIEW (UI-06, FR-09, FR-10, FR-11, FR-21) ====================
  async function renderCheckout() {
    if (!isCustomerLoggedIn()) {
      location.hash = `#/login?next=${encodeURIComponent('#/checkout')}`;
      return;
    }

    let addresses = [];
    try {
      const [cartData, addrData] = await Promise.all([apiRequest('/api/cart'), apiRequest('/api/addresses')]);
      state.cart = cartData;
      addresses = addrData.addresses || [];
      updateHeader();
    } catch (err) {
      root.innerHTML = `<div class="container" style="padding-top:32px;"><div class="alert alert-error">${escapeHtml(err.message)}</div></div>`;
      return;
    }

    if (!state.cart.items || state.cart.items.length === 0) {
      location.hash = '#/cart';
      return;
    }

    let selectedAddressId = (addresses.find((a) => a.is_default) || addresses[0] || {}).id || null;
    let appliedPromo = null;
    let discountAmount = 0;

    function drawCheckout() {
      const subtotal = state.cart.subtotal;
      const shippingFee = subtotal >= 500000 ? 0 : 30000;
      const total = Math.max(0, subtotal - discountAmount) + shippingFee;

      root.innerHTML = `
        <div class="container" style="padding-top:28px;">
          <h1 class="section-title" style="margin-bottom:20px;">Thanh toán đơn hàng</h1>
          <div class="split-layout">
            <div>
              <div class="card" style="margin-bottom:20px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                  <h3 style="margin:0;">1. Địa chỉ nhận hàng</h3>
                  <button type="button" id="toggle-new-addr" class="btn btn-outline btn-sm">+ Thêm địa chỉ mới</button>
                </div>

                <div id="addr-list">
                  ${
                    addresses.length > 0
                      ? addresses
                          .map(
                            (a) => `
                        <label style="display:flex;gap:10px;padding:12px;border:1px solid ${selectedAddressId === a.id ? 'var(--ink)' : 'var(--border)'};border-radius:8px;margin-bottom:10px;cursor:pointer;background:${selectedAddressId === a.id ? 'var(--surface-alt)' : '#fff'};">
                          <input type="radio" name="selected_addr" value="${a.id}" ${selectedAddressId === a.id ? 'checked' : ''} />
                          <div>
                            <strong>${escapeHtml(a.recipient)}</strong> • ${escapeHtml(a.phone)} ${a.is_default ? '<span class="status-pill badge-in">Mặc định</span>' : ''}
                            <div style="font-size:0.9rem;color:var(--ink-muted);">
                              ${escapeHtml(a.address_line)}, ${escapeHtml(a.ward)}, ${escapeHtml(a.province)}
                            </div>
                          </div>
                        </label>`
                          )
                          .join('')
                      : '<div class="alert alert-warning">Bạn chưa có địa chỉ giao hàng. Vui lòng thêm địa chỉ bên dưới.</div>'
                  }
                </div>

                <form id="new-addr-form" style="display:${addresses.length === 0 ? 'block' : 'none'};margin-top:14px;padding-top:14px;border-top:1px solid var(--border);">
                  <div class="form-row">
                    <div class="form-group">
                      <label>Người nhận</label>
                      <input id="na-recipient" class="form-control" required value="${escapeHtml(state.customer?.full_name || '')}" />
                    </div>
                    <div class="form-group">
                      <label>Số điện thoại</label>
                      <input id="na-phone" class="form-control" required value="${escapeHtml(state.customer?.phone || '')}" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label>Số nhà, tên đường</label>
                    <input id="na-line" class="form-control" required placeholder="VD: 128 Nguyễn Huệ" />
                  </div>
                  <div class="form-row">
                    <div class="form-group">
                      <label>Phường/Xã, Quận/Huyện</label>
                      <input id="na-ward" class="form-control" required placeholder="VD: Phường Bến Nghé, Quận 1" />
                    </div>
                    <div class="form-group">
                      <label>Tỉnh/Thành phố</label>
                      <input id="na-province" class="form-control" required placeholder="VD: TP. Hồ Chí Minh" />
                    </div>
                  </div>
                  <button type="submit" class="btn btn-primary btn-sm">Lưu địa chỉ này</button>
                </form>
              </div>

              <div class="card">
                <h3 style="margin-top:0;">2. Phương thức thanh toán & Ghi chú</h3>
                <div style="padding:12px;border:1px solid var(--ink);border-radius:8px;background:var(--surface-alt);margin-bottom:14px;">
                  <strong>Thanh toán khi nhận hàng (COD)</strong>
                  <div style="font-size:0.86rem;color:var(--ink-muted);">Bạn thanh toán tiền mặt cho nhân viên giao hàng sau khi kiểm tra sản phẩm. Trạng thái ban đầu: Chưa thanh toán (UNPAID).</div>
                </div>
                <div class="form-group">
                  <label for="order-note">Ghi chú cho đơn hàng (tùy chọn)</label>
                  <textarea id="order-note" class="form-control" rows="2" placeholder="VD: Giao giờ hành chính, gọi trước khi giao..."></textarea>
                </div>
              </div>
            </div>

            <div class="card">
              <h3 style="margin-top:0;">Đơn hàng (${state.cart.total_quantity} sản phẩm)</h3>
              <div style="max-height:240px;overflow-y:auto;margin-bottom:14px;">
                ${state.cart.items
                  .map(
                    (it) => `
                  <div style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);font-size:0.88rem;">
                    <div>
                      <strong>${escapeHtml(it.product_name)}</strong>
                      <div style="color:var(--ink-muted);">${escapeHtml(it.color)} / ${escapeHtml(it.size)} × ${it.quantity}</div>
                    </div>
                    <strong>${formatVnd(it.line_total)}</strong>
                  </div>`
                  )
                  .join('')}
              </div>

              <div class="form-group">
                <label>Mã giảm giá (gợi ý: <code>ANHMEN10</code>, <code>GIAM50K</code>)</label>
                <div style="display:flex;gap:8px;">
                  <input id="promo-input" class="form-control" placeholder="Nhập mã khuyến mãi" value="${escapeHtml(appliedPromo || '')}" />
                  <button type="button" id="btn-apply-promo" class="btn btn-outline btn-sm">Áp dụng</button>
                </div>
                <div id="promo-msg" style="font-size:0.84rem;margin-top:5px;">
                  ${appliedPromo ? `<span style="color:var(--success);">✓ Đã áp dụng mã ${escapeHtml(appliedPromo)} (-${formatVnd(discountAmount)})</span>` : ''}
                </div>
              </div>

              <div class="summary-line"><span>Tạm tính</span><span>${formatVnd(subtotal)}</span></div>
              <div class="summary-line"><span>Giảm giá</span><span style="color:var(--success);">-${formatVnd(discountAmount)}</span></div>
              <div class="summary-line"><span>Phí vận chuyển</span><span>${shippingFee === 0 ? 'Miễn phí' : formatVnd(shippingFee)}</span></div>
              <div class="summary-line summary-total"><span>Tổng thanh toán</span><span style="color:var(--accent);">${formatVnd(total)}</span></div>

              <div id="checkout-error" style="margin-top:10px;"></div>
              <button type="button" id="btn-place-order" class="btn btn-accent btn-block" style="margin-top:14px;">Xác nhận đặt hàng (COD)</button>
            </div>
          </div>
        </div>
      `;

      document.querySelectorAll('input[name="selected_addr"]').forEach((r) => {
        r.addEventListener('change', () => {
          selectedAddressId = Number(r.value);
          drawCheckout();
        });
      });

      document.getElementById('toggle-new-addr')?.addEventListener('click', () => {
        const f = document.getElementById('new-addr-form');
        f.style.display = f.style.display === 'none' ? 'block' : 'none';
      });

      document.getElementById('new-addr-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await apiRequest('/api/addresses', {
            method: 'POST',
            body: {
              recipient: document.getElementById('na-recipient').value,
              phone: document.getElementById('na-phone').value,
              address_line: document.getElementById('na-line').value,
              ward: document.getElementById('na-ward').value,
              province: document.getElementById('na-province').value,
              is_default: addresses.length === 0,
            },
          });
          addresses.unshift(res.address);
          selectedAddressId = res.address.id;
          showToast('Đã lưu địa chỉ giao hàng mới', 'success');
          drawCheckout();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      document.getElementById('btn-apply-promo')?.addEventListener('click', async () => {
        const code = document.getElementById('promo-input').value.trim();
        if (!code) {
          appliedPromo = null;
          discountAmount = 0;
          drawCheckout();
          return;
        }
        try {
          const res = await apiRequest('/api/promotions/validate', {
            method: 'POST',
            body: { code, subtotal: state.cart.subtotal },
          });
          appliedPromo = res.promotion.code;
          discountAmount = res.discount;
          showToast(`Áp dụng mã ${appliedPromo} thành công!`, 'success');
          drawCheckout();
        } catch (err) {
          appliedPromo = null;
          discountAmount = 0;
          document.getElementById('promo-msg').innerHTML = `<span style="color:var(--danger);">${escapeHtml(err.message)}</span>`;
        }
      });

      document.getElementById('btn-place-order')?.addEventListener('click', async () => {
        const errBox = document.getElementById('checkout-error');
        errBox.innerHTML = '';
        if (!selectedAddressId) {
          errBox.innerHTML = '<div class="alert alert-error">Vui lòng chọn hoặc tạo địa chỉ giao hàng trước khi đặt hàng.</div>';
          return;
        }
        const btn = document.getElementById('btn-place-order');
        btn.disabled = true;
        btn.textContent = 'Đang xử lý đơn hàng...';
        try {
          const res = await apiRequest('/api/orders', {
            method: 'POST',
            body: {
              address_id: selectedAddressId,
              payment_method: 'COD',
              promotion_code: appliedPromo,
              note: document.getElementById('order-note').value,
            },
          });
          state.cart = { items: [], subtotal: 0, total_quantity: 0 };
          state.unreadNotifs += 1;
          updateHeader();
          showToast(`Đặt hàng ${res.order.order_code} thành công!`, 'success');
          location.hash = `#/account?tab=orders&order=${res.order.id}`;
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Xác nhận đặt hàng (COD)';
          errBox.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
          showToast(err.message, 'error');
        }
      });
    }

    drawCheckout();
  }

  // ==================== ACCOUNT VIEW (UI-07, FR-09, FR-12, FR-13, FR-14, FR-25, FR-26) ====================
  async function renderAccount(queryParams) {
    if (!isCustomerLoggedIn()) {
      location.hash = `#/login?next=${encodeURIComponent('#/account')}`;
      return;
    }
    let activeTab = queryParams.get('tab') || 'orders';

    async function loadAndDraw() {
      let orders = [];
      let addresses = [];
      let wishlist = [];
      let notifications = [];
      try {
        const [oRes, aRes, wRes, nRes] = await Promise.all([
          apiRequest('/api/orders/my'),
          apiRequest('/api/addresses'),
          apiRequest('/api/wishlist'),
          apiRequest('/api/notifications'),
        ]);
        orders = oRes.orders || [];
        addresses = aRes.addresses || [];
        wishlist = wRes.items || [];
        notifications = nRes.notifications || [];
        state.unreadNotifs = nRes.unread_count || 0;
        updateHeader();
      } catch (err) {
        root.innerHTML = `<div class="container" style="padding-top:32px;"><div class="alert alert-error">${escapeHtml(err.message)}</div></div>`;
        return;
      }

      root.innerHTML = `
        <div class="container" style="padding-top:28px;">
          <div class="section-header">
            <div>
              <h1 class="section-title">Tài khoản: ${escapeHtml(state.customer.full_name)}</h1>
              <p class="section-subtitle">${escapeHtml(state.user.email)} • ${escapeHtml(state.customer.phone)}</p>
            </div>
          </div>

          <div class="category-pills">
            <button class="pill-btn ${activeTab === 'orders' ? 'active' : ''}" data-acc-tab="orders">Đơn hàng (${orders.length})</button>
            <button class="pill-btn ${activeTab === 'profile' ? 'active' : ''}" data-acc-tab="profile">Hồ sơ & Mật khẩu</button>
            <button class="pill-btn ${activeTab === 'addresses' ? 'active' : ''}" data-acc-tab="addresses">Sổ địa chỉ (${addresses.length})</button>
            <button class="pill-btn ${activeTab === 'wishlist' ? 'active' : ''}" data-acc-tab="wishlist">Yêu thích (${wishlist.length})</button>
            <button class="pill-btn ${activeTab === 'notifications' ? 'active' : ''}" data-acc-tab="notifications">Thông báo (${state.unreadNotifs} mới)</button>
          </div>

          <div id="acc-panel"></div>
        </div>
      `;

      document.querySelectorAll('[data-acc-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeTab = btn.getAttribute('data-acc-tab');
          loadAndDraw();
        });
      });

      const panel = document.getElementById('acc-panel');

      if (activeTab === 'orders') {
        if (orders.length === 0) {
          panel.innerHTML = '<div class="card">Bạn chưa có đơn hàng nào. <a href="#/products" style="color:var(--accent);text-decoration:underline;">Mua sắm ngay</a></div>';
        } else {
          panel.innerHTML = orders
            .map((o) => {
              const canCancel = ['PENDING', 'CONFIRMED'].includes(o.status);
              return `
                <div class="card" style="margin-bottom:16px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding-bottom:12px;border-bottom:1px solid var(--border);">
                    <div>
                      <strong>Đơn #${escapeHtml(o.order_code)}</strong>
                      <span style="color:var(--ink-muted);font-size:0.85rem;margin-left:8px;">${escapeHtml(o.created_at)}</span>
                    </div>
                    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                      ${statusBadge(o.status)}
                      ${o.payment ? paymentBadge(o.payment.status) : ''}
                    </div>
                  </div>

                  <div style="padding:12px 0;">
                    ${o.items
                      .map(
                        (it) => `
                      <div style="display:flex;justify-content:space-between;font-size:0.92rem;padding:4px 0;">
                        <span>${escapeHtml(it.product_name)} (${escapeHtml(it.color)} / ${escapeHtml(it.size)}) × ${it.quantity}</span>
                        <strong>${formatVnd(it.unit_price * it.quantity)}</strong>
                      </div>`
                      )
                      .join('')}
                  </div>

                  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;padding-top:12px;border-top:1px solid var(--border);">
                    <div style="font-size:0.86rem;color:var(--ink-muted);">
                      Giao tới: ${escapeHtml(o.address.recipient)} (${escapeHtml(o.address.phone)}) — ${escapeHtml(o.address.address_line)}, ${escapeHtml(o.address.ward)}, ${escapeHtml(o.address.province)}
                    </div>
                    <div style="display:flex;align-items:center;gap:12px;">
                      <span>Tổng: <strong style="font-size:1.1rem;color:var(--accent);">${formatVnd(o.total)}</strong></span>
                      ${
                        canCancel
                          ? `<button class="btn btn-danger btn-sm" data-cancel-order="${o.id}">Hủy đơn hàng</button>`
                          : ['PROCESSING', 'SHIPPING'].includes(o.status)
                          ? '<span style="font-size:0.8rem;color:var(--ink-muted);">Muốn hủy vui lòng liên hệ cửa hàng</span>'
                          : ''
                      }
                    </div>
                  </div>
                </div>`;
            })
            .join('');

          panel.querySelectorAll('[data-cancel-order]').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const orderId = Number(btn.getAttribute('data-cancel-order'));
              if (!confirm('Bạn có chắc chắn muốn hủy đơn hàng này? Tồn kho sẽ được hoàn lại.')) return;
              try {
                await apiRequest(`/api/orders/${orderId}/cancel`, { method: 'PATCH' });
                showToast('Đã hủy đơn hàng thành công', 'success');
                loadAndDraw();
              } catch (err) {
                showToast(err.message, 'error');
              }
            });
          });
        }
      } else if (activeTab === 'profile') {
        panel.innerHTML = `
          <div class="form-row">
            <div class="card">
              <h3 style="margin-top:0;">Thông tin cá nhân</h3>
              <form id="profile-form">
                <div class="form-group">
                  <label>Email</label>
                  <input class="form-control" value="${escapeHtml(state.user.email)}" disabled />
                </div>
                <div class="form-group">
                  <label>Họ và tên</label>
                  <input id="prof-name" class="form-control" required value="${escapeHtml(state.customer.full_name)}" />
                </div>
                <div class="form-group">
                  <label>Số điện thoại</label>
                  <input id="prof-phone" class="form-control" required value="${escapeHtml(state.customer.phone)}" />
                </div>
                <button type="submit" class="btn btn-primary">Lưu thông tin</button>
              </form>
            </div>

            <div class="card">
              <h3 style="margin-top:0;">Đổi mật khẩu</h3>
              <form id="pw-form">
                <div class="form-group">
                  <label>Mật khẩu hiện tại</label>
                  <input id="pw-cur" class="form-control" type="password" required />
                </div>
                <div class="form-group">
                  <label>Mật khẩu mới (ít nhất 6 ký tự, gồm chữ và số)</label>
                  <input id="pw-new" class="form-control" type="password" required />
                </div>
                <button type="submit" class="btn btn-outline">Đổi mật khẩu</button>
              </form>
            </div>
          </div>
        `;

        document.getElementById('profile-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const res = await apiRequest('/api/customers/profile', {
              method: 'PUT',
              body: {
                full_name: document.getElementById('prof-name').value,
                phone: document.getElementById('prof-phone').value,
              },
            });
            state.customer = res.customer;
            updateHeader();
            showToast('Cập nhật hồ sơ thành công', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });

        document.getElementById('pw-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await apiRequest('/api/customers/change-password', {
              method: 'PUT',
              body: {
                current_password: document.getElementById('pw-cur').value,
                new_password: document.getElementById('pw-new').value,
              },
            });
            e.target.reset();
            showToast('Đổi mật khẩu thành công', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      } else if (activeTab === 'addresses') {
        panel.innerHTML = `
          <div class="split-layout">
            <div>
              ${
                addresses.length > 0
                  ? addresses
                      .map(
                        (a) => `
                      <div class="card" style="margin-bottom:12px;">
                        <div style="display:flex;justify-content:space-between;align-items:start;gap:10px;">
                          <div>
                            <strong>${escapeHtml(a.recipient)}</strong> • ${escapeHtml(a.phone)}
                            ${a.is_default ? '<span class="status-pill badge-in">Mặc định</span>' : ''}
                            <div style="color:var(--ink-muted);margin-top:4px;">${escapeHtml(a.address_line)}, ${escapeHtml(a.ward)}, ${escapeHtml(a.province)}</div>
                          </div>
                          <div style="display:flex;gap:6px;">
                            ${!a.is_default ? `<button class="btn btn-outline btn-sm" data-def-addr="${a.id}">Đặt mặc định</button>` : ''}
                            <button class="btn btn-danger btn-sm" data-del-addr="${a.id}">Xóa</button>
                          </div>
                        </div>
                      </div>`
                      )
                      .join('')
                  : '<div class="card">Chưa có địa chỉ nào.</div>'
              }
            </div>
            <div class="card">
              <h3 style="margin-top:0;">Thêm địa chỉ mới</h3>
              <form id="acc-addr-form">
                <div class="form-group"><label>Người nhận</label><input id="aa-rec" class="form-control" required /></div>
                <div class="form-group"><label>Số điện thoại</label><input id="aa-ph" class="form-control" required /></div>
                <div class="form-group"><label>Địa chỉ</label><input id="aa-line" class="form-control" required /></div>
                <div class="form-group"><label>Phường/Xã, Quận/Huyện</label><input id="aa-ward" class="form-control" required /></div>
                <div class="form-group"><label>Tỉnh/Thành phố</label><input id="aa-prov" class="form-control" required /></div>
                <label style="display:flex;gap:8px;align-items:center;margin-bottom:12px;">
                  <input id="aa-def" type="checkbox" /> Đặt làm địa chỉ mặc định
                </label>
                <button type="submit" class="btn btn-primary btn-block">Thêm địa chỉ</button>
              </form>
            </div>
          </div>
        `;

        document.getElementById('acc-addr-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await apiRequest('/api/addresses', {
              method: 'POST',
              body: {
                recipient: document.getElementById('aa-rec').value,
                phone: document.getElementById('aa-ph').value,
                address_line: document.getElementById('aa-line').value,
                ward: document.getElementById('aa-ward').value,
                province: document.getElementById('aa-prov').value,
                is_default: document.getElementById('aa-def').checked,
              },
            });
            showToast('Thêm địa chỉ thành công', 'success');
            loadAndDraw();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });

        panel.querySelectorAll('[data-def-addr]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const id = Number(btn.getAttribute('data-def-addr'));
            const addr = addresses.find((x) => x.id === id);
            if (!addr) return;
            try {
              await apiRequest(`/api/addresses/${id}`, {
                method: 'PUT',
                body: { ...addr, is_default: true },
              });
              loadAndDraw();
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
        });

        panel.querySelectorAll('[data-del-addr]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const id = Number(btn.getAttribute('data-del-addr'));
            try {
              await apiRequest(`/api/addresses/${id}`, { method: 'DELETE' });
              showToast('Đã xóa địa chỉ', 'success');
              loadAndDraw();
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
        });
      } else if (activeTab === 'wishlist') {
        panel.innerHTML =
          wishlist.length > 0
            ? `<div class="product-grid">${wishlist.map(renderProductCard).join('')}</div>`
            : '<div class="card">Bạn chưa lưu sản phẩm yêu thích nào.</div>';
      } else if (activeTab === 'notifications') {
        panel.innerHTML = `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <h3 style="margin:0;">Thông báo đơn hàng</h3>
              <button id="btn-read-all" class="btn btn-outline btn-sm">Đánh dấu tất cả đã đọc</button>
            </div>
            ${
              notifications.length > 0
                ? notifications
                    .map(
                      (n) => `
                  <div style="padding:12px;border-bottom:1px solid var(--border);background:${n.is_read ? '#fff' : '#fffbeb'};">
                    <div style="display:flex;justify-content:space-between;">
                      <strong>${escapeHtml(n.title)}</strong>
                      <small style="color:var(--ink-muted);">${escapeHtml(n.created_at)}</small>
                    </div>
                    <div style="font-size:0.9rem;margin-top:4px;">${escapeHtml(n.message)}</div>
                  </div>`
                    )
                    .join('')
                : '<p style="color:var(--ink-muted);">Chưa có thông báo.</p>'
            }
          </div>
        `;
        document.getElementById('btn-read-all')?.addEventListener('click', async () => {
          await apiRequest('/api/notifications/all/read', { method: 'PATCH' });
          loadAndDraw();
        });
      }
    }

    loadAndDraw();
  }

  // ==================== AUTH VIEWS (FR-01, FR-02, UI-09) ====================
  function renderLogin(queryParams) {
    const nextHash = queryParams.get('next') || '#/';
    root.innerHTML = `
      <div class="container" style="padding-top:40px;">
        <div class="card" style="max-width:460px;margin:0 auto;">
          <h1 style="margin-top:0;font-size:1.5rem;">Đăng nhập AnhMen</h1>
          <p style="color:var(--ink-muted);font-size:0.92rem;">Đăng nhập để quản lý giỏ hàng, đặt hàng và theo dõi đơn của bạn.</p>

          <div id="login-err"></div>
          <form id="login-form">
            <div class="form-group">
              <label for="login-email">Email</label>
              <input id="login-email" class="form-control" type="email" required placeholder="khachhang@anhmen.vn" />
            </div>
            <div class="form-group">
              <label for="login-pw">Mật khẩu</label>
              <input id="login-pw" class="form-control" type="password" required placeholder="••••••" />
            </div>
            <button type="submit" class="btn btn-primary btn-block">Đăng nhập</button>
          </form>

          <div style="margin-top:14px;padding:12px;background:var(--surface-alt);border-radius:8px;font-size:0.84rem;">
            <div style="font-weight:600;margin-bottom:6px;">Tài khoản dùng thử nhanh:</div>
            <div>Khách hàng: <code>khachhang@anhmen.vn</code> / <code>Customer123</code></div>
            <button id="fill-demo-cust" type="button" class="btn btn-outline btn-sm" style="margin-top:8px;">Điền nhanh tài khoản khách hàng</button>
          </div>

          <p style="text-align:center;margin-top:16px;font-size:0.9rem;">
            Chưa có tài khoản? <a href="#/register" style="color:var(--accent);font-weight:600;">Đăng ký ngay</a>
          </p>
        </div>
      </div>
    `;

    document.getElementById('fill-demo-cust').addEventListener('click', () => {
      document.getElementById('login-email').value = 'khachhang@anhmen.vn';
      document.getElementById('login-pw').value = 'Customer123';
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('login-err');
      errBox.innerHTML = '';
      try {
        const res = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: {
            email: document.getElementById('login-email').value,
            password: document.getElementById('login-pw').value,
          },
        });
        setSession(res.token, res.user, res.customer);
        await refreshSessionAndCart();
        showToast('Đăng nhập thành công!', 'success');
        if (res.user.role === 'ADMIN') {
          location.href = '/admin';
        } else {
          location.hash = nextHash;
        }
      } catch (err) {
        errBox.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      }
    });
  }

  function renderRegister() {
    root.innerHTML = `
      <div class="container" style="padding-top:36px;">
        <div class="card" style="max-width:480px;margin:0 auto;">
          <h1 style="margin-top:0;font-size:1.5rem;">Đăng ký tài khoản AnhMen</h1>
          <div id="reg-err"></div>
          <form id="reg-form">
            <div class="form-group">
              <label for="reg-name">Họ và tên</label>
              <input id="reg-name" class="form-control" required placeholder="Nguyễn Văn A" />
            </div>
            <div class="form-group">
              <label for="reg-email">Email</label>
              <input id="reg-email" class="form-control" type="email" required placeholder="email@domain.com" />
            </div>
            <div class="form-group">
              <label for="reg-phone">Số điện thoại</label>
              <input id="reg-phone" class="form-control" required placeholder="0901234567" />
            </div>
            <div class="form-group">
              <label for="reg-pw">Mật khẩu (tối thiểu 6 ký tự, gồm chữ và số)</label>
              <input id="reg-pw" class="form-control" type="password" required />
            </div>
            <button type="submit" class="btn btn-primary btn-block">Tạo tài khoản</button>
          </form>
          <p style="text-align:center;margin-top:16px;font-size:0.9rem;">
            Đã có tài khoản? <a href="#/login" style="color:var(--accent);font-weight:600;">Đăng nhập</a>
          </p>
        </div>
      </div>
    `;

    document.getElementById('reg-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('reg-err');
      errBox.innerHTML = '';
      try {
        const res = await apiRequest('/api/auth/register', {
          method: 'POST',
          body: {
            full_name: document.getElementById('reg-name').value,
            email: document.getElementById('reg-email').value,
            phone: document.getElementById('reg-phone').value,
            password: document.getElementById('reg-pw').value,
          },
        });
        setSession(res.token, res.user, res.customer);
        await refreshSessionAndCart();
        showToast('Đăng ký tài khoản thành công!', 'success');
        location.hash = '#/';
      } catch (err) {
        errBox.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      }
    });
  }

  function renderSizeGuide() {
    root.innerHTML = `
      <div class="container" style="padding-top:28px;">
        <div class="card">
          <h1 style="margin-top:0;">Hướng dẫn chọn kích cỡ AnhMen</h1>
          <p style="color:var(--ink-muted);">Thông số được thiết kế theo vóc dáng chuẩn nam giới Việt Nam. Nếu bạn thích mặc rộng thoải mái hoặc nằm giữa 2 size, hãy chọn size lớn hơn.</p>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Size</th><th>Chiều cao (cm)</th><th>Cân nặng (kg)</th><th>Vòng ngực (cm)</th><th>Vòng eo (cm)</th></tr></thead>
              <tbody>
                <tr><td><strong>S / 29</strong></td><td>162 – 168</td><td>52 – 60</td><td>88 – 92</td><td>74 – 77</td></tr>
                <tr><td><strong>M / 30</strong></td><td>168 – 174</td><td>60 – 68</td><td>92 – 96</td><td>78 – 81</td></tr>
                <tr><td><strong>L / 31</strong></td><td>174 – 180</td><td>68 – 76</td><td>96 – 100</td><td>82 – 85</td></tr>
                <tr><td><strong>XL / 32</strong></td><td>178 – 186</td><td>76 – 85</td><td>100 – 106</td><td>86 – 90</td></tr>
              </tbody>
            </table>
          </div>
          <div style="margin-top:20px;">
            <a href="#/products" class="btn btn-primary">Mua sắm ngay</a>
          </div>
        </div>
      </div>
    `;
  }

  // Notifications modal trigger
  document.getElementById('btn-notif')?.addEventListener('click', () => {
    location.hash = '#/account?tab=notifications';
  });

  // Mobile menu toggle
  document.getElementById('mobile-menu-toggle')?.addEventListener('click', () => {
    document.getElementById('main-nav').classList.toggle('open');
  });

  function highlightNav(hash) {
    document.querySelectorAll('#main-nav a').forEach((a) => a.classList.remove('active'));
    if (hash.startsWith('#/products') || hash.startsWith('#/product/')) {
      document.querySelector('[data-nav="products"]')?.classList.add('active');
    } else if (hash.startsWith('#/size-guide')) {
      document.querySelector('[data-nav="size-guide"]')?.classList.add('active');
    } else if (hash === '#/' || hash === '') {
      document.querySelector('[data-nav="home"]')?.classList.add('active');
    }
    document.getElementById('main-nav')?.classList.remove('open');
  }

  async function route() {
    const rawHash = location.hash || '#/';
    const [pathPart, queryPart] = rawHash.split('?');
    const queryParams = new URLSearchParams(queryPart || '');
    highlightNav(pathPart);

    if (pathPart === '#/' || pathPart === '') {
      await renderHome();
    } else if (pathPart === '#/products') {
      await renderCatalog(queryParams);
    } else if (pathPart.startsWith('#/product/')) {
      const id = pathPart.replace('#/product/', '');
      await renderProductDetail(id);
    } else if (pathPart === '#/cart') {
      await renderCart();
    } else if (pathPart === '#/checkout') {
      await renderCheckout();
    } else if (pathPart === '#/account') {
      await renderAccount(queryParams);
    } else if (pathPart === '#/login') {
      renderLogin(queryParams);
    } else if (pathPart === '#/register') {
      renderRegister();
    } else if (pathPart === '#/size-guide') {
      renderSizeGuide();
    } else {
      await renderHome();
    }
    window.scrollTo({ top: 0 });
  }

  window.addEventListener('hashchange', route);

  refreshSessionAndCart().then(route);
})();
