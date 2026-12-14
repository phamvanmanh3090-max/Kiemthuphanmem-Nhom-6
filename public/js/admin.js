(function () {
  const {
    formatVnd,
    escapeHtml,
    getToken,
    setSession,
    clearSession,
    apiRequest,
    showToast,
    statusBadge,
    paymentBadge,
  } = window.AnhMenCommon;

  const adminRoot = document.getElementById('admin-root');

  const ORDER_NEXT_ACTIONS = {
    PENDING: [
      { status: 'CONFIRMED', label: 'Xác nhận đơn', cls: 'btn-primary' },
      { status: 'CANCELLED', label: 'Hủy đơn', cls: 'btn-danger' },
    ],
    CONFIRMED: [
      { status: 'PROCESSING', label: 'Chuẩn bị hàng', cls: 'btn-primary' },
      { status: 'CANCELLED', label: 'Hủy đơn', cls: 'btn-danger' },
    ],
    PROCESSING: [{ status: 'SHIPPING', label: 'Giao vận chuyển', cls: 'btn-primary' }],
    SHIPPING: [{ status: 'DELIVERED', label: 'Đã giao hàng', cls: 'btn-accent' }],
    DELIVERED: [],
    CANCELLED: [],
  };

  let currentTab = 'dashboard';
  let currentUser = null;

  async function init() {
    const token = getToken();
    if (token) {
      try {
        const me = await apiRequest('/api/auth/me');
        currentUser = me.user;
      } catch (_) {
        clearSession();
        currentUser = null;
      }
    }

    if (!currentUser || currentUser.role !== 'ADMIN') {
      renderAdminLogin();
      return;
    }
    renderShell();
  }

  function renderAdminLogin() {
    const isCustomer = currentUser && currentUser.role !== 'ADMIN';
    adminRoot.innerHTML = `
      <div class="container" style="padding-top:60px;">
        <div class="card" style="max-width:460px;margin:0 auto;">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;">
            <span class="brand-mark">AM</span>
            <h1 style="margin:0;font-size:1.35rem;">AnhMen Admin Portal</h1>
          </div>
          ${
            isCustomer
              ? `<div class="alert alert-error">Tài khoản hiện tại (${escapeHtml(currentUser.email)}) có quyền <strong>CUSTOMER</strong>, không thể truy cập trang quản trị. Vui lòng đăng nhập bằng tài khoản ADMIN.</div>`
              : '<p style="color:var(--ink-muted);font-size:0.92rem;">Đăng nhập bằng tài khoản quản trị viên để quản lý cửa hàng.</p>'
          }
          <div id="adm-login-err"></div>
          <form id="adm-login-form">
            <div class="form-group">
              <label>Email quản trị</label>
              <input id="adm-email" class="form-control" type="email" required placeholder="admin@anhmen.vn" />
            </div>
            <div class="form-group">
              <label>Mật khẩu</label>
              <input id="adm-pw" class="form-control" type="password" required />
            </div>
            <button type="submit" class="btn btn-primary btn-block">Đăng nhập Quản trị</button>
          </form>

          <div style="margin-top:14px;padding:12px;background:var(--surface-alt);border-radius:8px;font-size:0.84rem;">
            <div>Admin mẫu: <code>admin@anhmen.vn</code> / <code>Admin123</code></div>
            <button id="fill-demo-adm" type="button" class="btn btn-outline btn-sm" style="margin-top:8px;">Điền nhanh tài khoản Admin</button>
          </div>
          <div style="margin-top:14px;text-align:center;">
            <a href="/" style="color:var(--accent);font-size:0.9rem;">← Quay lại trang bán hàng</a>
          </div>
        </div>
      </div>
    `;

    document.getElementById('fill-demo-adm').addEventListener('click', () => {
      document.getElementById('adm-email').value = 'admin@anhmen.vn';
      document.getElementById('adm-pw').value = 'Admin123';
    });

    document.getElementById('adm-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('adm-login-err');
      errBox.innerHTML = '';
      try {
        const res = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: {
            email: document.getElementById('adm-email').value,
            password: document.getElementById('adm-pw').value,
          },
        });
        if (res.user.role !== 'ADMIN') {
          errBox.innerHTML = '<div class="alert alert-error">Tài khoản này không có quyền ADMIN.</div>';
          return;
        }
        setSession(res.token, res.user, res.customer);
        currentUser = res.user;
        showToast('Đăng nhập quản trị thành công', 'success');
        renderShell();
      } catch (err) {
        errBox.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      }
    });
  }

  function renderShell() {
    const navItems = [
      { id: 'dashboard', label: 'Tổng quan (Dashboard)' },
      { id: 'orders', label: 'Đơn hàng' },
      { id: 'products', label: 'Sản phẩm' },
      { id: 'variants', label: 'Biến thể & Tồn kho' },
      { id: 'categories', label: 'Danh mục' },
      { id: 'customers', label: 'Khách hàng' },
      { id: 'promotions', label: 'Khuyến mãi' },
    ];

    adminRoot.innerHTML = `
      <div class="admin-shell">
        <aside class="admin-sidebar">
          <div style="padding:8px 12px 16px;border-bottom:1px solid #374151;margin-bottom:8px;">
            <div class="brand-logo" style="color:#fff;font-size:1.1rem;">
              <span class="brand-mark" style="background:#b45309;">AM</span>
              <span>ADMIN</span>
            </div>
            <div style="font-size:0.78rem;color:#9ca3af;margin-top:6px;">${escapeHtml(currentUser.email)}</div>
          </div>
          ${navItems
            .map(
              (n) =>
                `<button class="admin-nav-btn ${currentTab === n.id ? 'active' : ''}" data-adm-nav="${n.id}">${n.label}</button>`
            )
            .join('')}
          <div style="margin-top:auto;padding-top:16px;border-top:1px solid #374151;display:flex;flex-direction:column;gap:8px;">
            <a href="/" class="admin-nav-btn" style="color:#fcd34d;">← Xem Storefront</a>
            <button id="adm-logout" class="admin-nav-btn" style="color:#fca5a5;">Đăng xuất</button>
          </div>
        </aside>
        <main id="admin-content" class="admin-main">
          <div class="card">Đang tải dữ liệu...</div>
        </main>
      </div>
    `;

    document.querySelectorAll('[data-adm-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentTab = btn.getAttribute('data-adm-nav');
        renderShell();
      });
    });

    document.getElementById('adm-logout').addEventListener('click', async () => {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST' });
      } catch (_) {}
      clearSession();
      currentUser = null;
      renderAdminLogin();
    });

    loadTabContent();
  }

  async function loadTabContent() {
    const content = document.getElementById('admin-content');
    try {
      if (currentTab === 'dashboard') await renderDashboard(content);
      else if (currentTab === 'categories') await renderCategories(content);
      else if (currentTab === 'products') await renderProducts(content);
      else if (currentTab === 'variants') await renderVariants(content);
      else if (currentTab === 'orders') await renderOrders(content);
      else if (currentTab === 'customers') await renderCustomers(content);
      else if (currentTab === 'promotions') await renderPromotions(content);
    } catch (err) {
      content.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    }
  }

  // ================= DASHBOARD =================
  async function renderDashboard(el) {
    const data = await apiRequest('/api/admin/dashboard');
    const s = data.summary;

    el.innerHTML = `
      <h1 class="section-title" style="margin-bottom:20px;">Tổng quan cửa hàng AnhMen</h1>
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Doanh thu (trừ đơn hủy)</div>
          <div class="kpi-value" style="color:var(--accent);">${formatVnd(s.total_revenue)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Đã thu tiền COD</div>
          <div class="kpi-value" style="color:var(--success);">${formatVnd(s.paid_amount)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Tổng đơn hàng</div>
          <div class="kpi-value">${s.total_orders}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Khách hàng / Sản phẩm</div>
          <div class="kpi-value">${s.total_customers} / ${s.total_products}</div>
        </div>
      </div>

      <div class="form-row" style="margin-bottom:20px;">
        <div class="card">
          <h3 style="margin-top:0;">Sản phẩm bán chạy</h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Sản phẩm</th><th>Đã bán</th><th>Doanh số</th></tr></thead>
              <tbody>
                ${
                  data.top_products.length > 0
                    ? data.top_products
                        .map(
                          (tp) =>
                            `<tr><td>${escapeHtml(tp.product_name)}</td><td>${tp.total_sold}</td><td>${formatVnd(tp.total_sales)}</td></tr>`
                        )
                        .join('')
                    : '<tr><td colspan="3">Chưa có dữ liệu bán hàng</td></tr>'
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 style="margin-top:0;">Cảnh báo sắp hết hàng (≤ 5)</h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>SKU</th><th>Sản phẩm</th><th>Tồn</th></tr></thead>
              <tbody>
                ${
                  data.low_stock_variants.length > 0
                    ? data.low_stock_variants
                        .map(
                          (lv) =>
                            `<tr><td><code>${escapeHtml(lv.sku)}</code></td><td>${escapeHtml(lv.product_name)} (${escapeHtml(lv.color)}/${escapeHtml(lv.size)})</td><td><strong style="color:var(--danger);">${lv.stock_quantity}</strong></td></tr>`
                        )
                        .join('')
                    : '<tr><td colspan="3">Tất cả biến thể đều đủ tồn kho</td></tr>'
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="card">
        <h3 style="margin-top:0;">Đơn hàng gần đây</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Mã đơn</th><th>Khách hàng</th><th>Tổng tiền</th><th>Trạng thái</th><th>Thanh toán</th></tr></thead>
            <tbody>
              ${data.recent_orders
                .map(
                  (ro) =>
                    `<tr>
                      <td><strong>${escapeHtml(ro.order_code)}</strong></td>
                      <td>${escapeHtml(ro.customer_name)}</td>
                      <td>${formatVnd(ro.total)}</td>
                      <td>${statusBadge(ro.status)}</td>
                      <td>${paymentBadge(ro.payment_status)}</td>
                    </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ================= CATEGORIES =================
  async function renderCategories(el) {
    const data = await apiRequest('/api/admin/categories');
    const categories = data.categories || [];

    el.innerHTML = `
      <h1 class="section-title" style="margin-bottom:20px;">Quản lý danh mục</h1>
      <div class="split-layout">
        <div class="card">
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>ID</th><th>Tên danh mục</th><th>Slug</th><th>Số SP</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
              <tbody>
                ${categories
                  .map(
                    (c) => `
                  <tr>
                    <td>${c.id}</td>
                    <td><strong>${escapeHtml(c.name)}</strong></td>
                    <td><code>${escapeHtml(c.slug)}</code></td>
                    <td>${c.product_count}</td>
                    <td><span class="status-pill ${c.status === 'ACTIVE' ? 'badge-in' : 'badge-out'}">${c.status}</span></td>
                    <td>
                      <button class="btn btn-outline btn-sm" data-cat-toggle="${c.id}" data-status="${c.status}">
                        ${c.status === 'ACTIVE' ? 'Ẩn' : 'Hiện'}
                      </button>
                    </td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 style="margin-top:0;">Thêm danh mục mới</h3>
          <form id="adm-cat-form">
            <div class="form-group"><label>Tên danh mục</label><input id="cat-name" class="form-control" required /></div>
            <div class="form-group"><label>Slug (tùy chọn)</label><input id="cat-slug" class="form-control" placeholder="tu-dong-neu-de-trong" /></div>
            <button type="submit" class="btn btn-primary btn-block">Tạo danh mục</button>
          </form>
        </div>
      </div>
    `;

    document.getElementById('adm-cat-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiRequest('/api/admin/categories', {
          method: 'POST',
          body: {
            name: document.getElementById('cat-name').value,
            slug: document.getElementById('cat-slug').value || undefined,
          },
        });
        showToast('Tạo danh mục thành công', 'success');
        loadTabContent();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    el.querySelectorAll('[data-cat-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-cat-toggle'));
        const cur = btn.getAttribute('data-status');
        try {
          if (cur === 'ACTIVE') {
            await apiRequest(`/api/admin/categories/${id}`, { method: 'DELETE' });
          } else {
            await apiRequest(`/api/admin/categories/${id}`, { method: 'PUT', body: { status: 'ACTIVE' } });
          }
          showToast('Đã cập nhật trạng thái danh mục', 'success');
          loadTabContent();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  // ================= PRODUCTS =================
  async function renderProducts(el) {
    const [pData, cData] = await Promise.all([apiRequest('/api/admin/products'), apiRequest('/api/admin/categories')]);
    const products = pData.products || [];
    const categories = cData.categories || [];

    el.innerHTML = `
      <h1 class="section-title" style="margin-bottom:20px;">Quản lý sản phẩm</h1>
      <div class="card" style="margin-bottom:20px;">
        <h3 style="margin-top:0;">Thêm sản phẩm mới</h3>
        <form id="adm-prod-form">
          <div class="form-row">
            <div class="form-group">
              <label>Danh mục</label>
              <select id="ap-cat" class="form-control" required>
                ${categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Mã sản phẩm (Code)</label>
              <input id="ap-code" class="form-control" placeholder="VD: AM-SM09" required />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>Tên sản phẩm</label>
              <input id="ap-name" class="form-control" required />
            </div>
            <div class="form-group">
              <label>Giá niêm yết (VNĐ)</label>
              <input id="ap-price" class="form-control" type="number" min="0" required />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>Ảnh đại diện</label>
              <select id="ap-img" class="form-control">
                <option value="/images/garment-shirt.svg">Áo Sơ Mi (/images/garment-shirt.svg)</option>
                <option value="/images/garment-polo.svg">Áo Polo (/images/garment-polo.svg)</option>
                <option value="/images/garment-tshirt.svg">Áo Thun (/images/garment-tshirt.svg)</option>
                <option value="/images/garment-trousers.svg">Quần Âu (/images/garment-trousers.svg)</option>
                <option value="/images/garment-chino.svg">Quần Kaki (/images/garment-chino.svg)</option>
                <option value="/images/garment-jeans.svg">Quần Jeans (/images/garment-jeans.svg)</option>
                <option value="/images/garment-blazer.svg">Áo Blazer (/images/garment-blazer.svg)</option>
                <option value="/images/garment-jacket.svg">Áo Khoác (/images/garment-jacket.svg)</option>
              </select>
            </div>
            <div class="form-group" style="display:flex;align-items:end;padding-bottom:8px;">
              <label style="display:flex;gap:8px;align-items:center;margin:0;">
                <input id="ap-feat" type="checkbox" /> Hiển thị nổi bật trên Trang chủ
              </label>
            </div>
          </div>
          <div class="form-group">
            <label>Mô tả sản phẩm</label>
            <textarea id="ap-desc" class="form-control" rows="2"></textarea>
          </div>
          <button type="submit" class="btn btn-primary">Thêm sản phẩm</button>
        </form>
      </div>

      <div class="card">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Mã</th><th>Sản phẩm</th><th>Danh mục</th><th>Giá gốc</th><th>Biến thể</th><th>Tổng tồn</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>
              ${products
                .map(
                  (p) => `
                <tr>
                  <td><code>${escapeHtml(p.code)}</code></td>
                  <td><strong>${escapeHtml(p.name)}</strong></td>
                  <td>${escapeHtml(p.category_name)}</td>
                  <td>${formatVnd(p.base_price)}</td>
                  <td>${p.variant_count}</td>
                  <td>${p.total_stock}</td>
                  <td><span class="status-pill ${p.status === 'ACTIVE' ? 'badge-in' : 'badge-out'}">${p.status}</span></td>
                  <td>
                    <button class="btn btn-outline btn-sm" data-prod-toggle="${p.id}" data-status="${p.status}">
                      ${p.status === 'ACTIVE' ? 'Ẩn SP' : 'Hiện SP'}
                    </button>
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('adm-prod-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiRequest('/api/admin/products', {
          method: 'POST',
          body: {
            category_id: Number(document.getElementById('ap-cat').value),
            code: document.getElementById('ap-code').value,
            name: document.getElementById('ap-name').value,
            base_price: Number(document.getElementById('ap-price').value),
            images: [document.getElementById('ap-img').value],
            is_featured: document.getElementById('ap-feat').checked,
            description: document.getElementById('ap-desc').value,
          },
        });
        showToast('Thêm sản phẩm thành công. Hãy thêm biến thể ở tab Biến thể & Tồn kho!', 'success');
        loadTabContent();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    el.querySelectorAll('[data-prod-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-prod-toggle'));
        const cur = btn.getAttribute('data-status');
        try {
          if (cur === 'ACTIVE') {
            await apiRequest(`/api/admin/products/${id}`, { method: 'DELETE' });
          } else {
            await apiRequest(`/api/admin/products/${id}`, { method: 'PUT', body: { status: 'ACTIVE' } });
          }
          showToast('Đã cập nhật trạng thái sản phẩm', 'success');
          loadTabContent();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  // ================= VARIANTS & STOCK =================
  async function renderVariants(el) {
    const [vData, pData] = await Promise.all([apiRequest('/api/admin/variants'), apiRequest('/api/admin/products')]);
    const variants = vData.variants || [];
    const products = pData.products || [];

    el.innerHTML = `
      <h1 class="section-title" style="margin-bottom:20px;">Quản lý biến thể & Tồn kho (SKU)</h1>
      <div class="card" style="margin-bottom:20px;">
        <h3 style="margin-top:0;">Thêm biến thể mới</h3>
        <form id="adm-var-form">
          <div class="form-row">
            <div class="form-group">
              <label>Sản phẩm</label>
              <select id="av-prod" class="form-control" required>
                ${products.map((p) => `<option value="${p.id}">[${escapeHtml(p.code)}] ${escapeHtml(p.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>SKU (duy nhất)</label>
              <input id="av-sku" class="form-control" required placeholder="VD: AM-SM01-DE-XL" />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>Size</label><input id="av-size" class="form-control" required placeholder="S, M, L, XL, 30..." /></div>
            <div class="form-group"><label>Màu sắc</label><input id="av-color" class="form-control" required placeholder="Đen, Trắng..." /></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>Giá bán (VNĐ)</label><input id="av-price" class="form-control" type="number" min="0" required /></div>
            <div class="form-group"><label>Tồn kho ban đầu</label><input id="av-stock" class="form-control" type="number" min="0" required /></div>
          </div>
          <button type="submit" class="btn btn-primary">Thêm biến thể</button>
        </form>
      </div>

      <div class="card">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>SKU</th><th>Sản phẩm</th><th>Size / Màu</th><th>Giá</th><th>Tồn kho</th><th>Cập nhật</th></tr></thead>
            <tbody>
              ${variants
                .map(
                  (v) => `
                <tr>
                  <td><code>${escapeHtml(v.sku)}</code></td>
                  <td>${escapeHtml(v.product_name)}</td>
                  <td>${escapeHtml(v.size)} / ${escapeHtml(v.color)}</td>
                  <td>${formatVnd(v.price)}</td>
                  <td><input type="number" min="0" class="form-control" style="width:90px;" value="${v.stock_quantity}" data-stock-val="${v.id}" /></td>
                  <td><button class="btn btn-outline btn-sm" data-save-stock="${v.id}">Lưu tồn</button></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('adm-var-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiRequest('/api/admin/variants', {
          method: 'POST',
          body: {
            product_id: Number(document.getElementById('av-prod').value),
            sku: document.getElementById('av-sku').value,
            size: document.getElementById('av-size').value,
            color: document.getElementById('av-color').value,
            price: Number(document.getElementById('av-price').value),
            stock_quantity: Number(document.getElementById('av-stock').value),
          },
        });
        showToast('Thêm biến thể thành công', 'success');
        loadTabContent();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    el.querySelectorAll('[data-save-stock]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-save-stock'));
        const input = el.querySelector(`[data-stock-val="${id}"]`);
        try {
          await apiRequest(`/api/admin/variants/${id}/stock`, {
            method: 'PUT',
            body: { stock_quantity: Number(input.value) },
          });
          showToast('Cập nhật tồn kho thành công', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  // ================= ORDERS =================
  let orderFilterStatus = '';
  async function renderOrders(el) {
    const query = orderFilterStatus ? `?status=${orderFilterStatus}` : '';
    const data = await apiRequest(`/api/admin/orders${query}`);
    const orders = data.orders || [];

    el.innerHTML = `
      <div class="section-header">
        <h1 class="section-title">Quản lý đơn hàng (${orders.length})</h1>
        <select id="adm-ord-filter" class="form-control" style="width:auto;">
          <option value="" ${orderFilterStatus === '' ? 'selected' : ''}>Tất cả trạng thái</option>
          <option value="PENDING" ${orderFilterStatus === 'PENDING' ? 'selected' : ''}>PENDING (Chờ xác nhận)</option>
          <option value="CONFIRMED" ${orderFilterStatus === 'CONFIRMED' ? 'selected' : ''}>CONFIRMED (Đã xác nhận)</option>
          <option value="PROCESSING" ${orderFilterStatus === 'PROCESSING' ? 'selected' : ''}>PROCESSING (Đang chuẩn bị)</option>
          <option value="SHIPPING" ${orderFilterStatus === 'SHIPPING' ? 'selected' : ''}>SHIPPING (Đang giao)</option>
          <option value="DELIVERED" ${orderFilterStatus === 'DELIVERED' ? 'selected' : ''}>DELIVERED (Đã giao)</option>
          <option value="CANCELLED" ${orderFilterStatus === 'CANCELLED' ? 'selected' : ''}>CANCELLED (Đã hủy)</option>
        </select>
      </div>

      ${orders
        .map((o) => {
          const nextActions = ORDER_NEXT_ACTIONS[o.status] || [];
          const canMarkPaid = o.status !== 'CANCELLED' && o.payment && o.payment.status === 'UNPAID';
          return `
            <div class="card" style="margin-bottom:14px;">
              <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--border);">
                <div>
                  <strong>#${escapeHtml(o.order_code)}</strong> • ${escapeHtml(o.customer?.full_name || '')} (${escapeHtml(o.customer?.phone || '')})
                  <div style="font-size:0.84rem;color:var(--ink-muted);">${escapeHtml(o.created_at)}</div>
                </div>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  ${statusBadge(o.status)}
                  ${o.payment ? paymentBadge(o.payment.status) : ''}
                </div>
              </div>
              <div style="padding:10px 0;font-size:0.9rem;">
                ${o.items
                  .map(
                    (it) =>
                      `<div>• ${escapeHtml(it.product_name)} (${escapeHtml(it.color)} / ${escapeHtml(it.size)}) × ${it.quantity} — <strong>${formatVnd(it.unit_price * it.quantity)}</strong></div>`
                  )
                  .join('')}
                <div style="color:var(--ink-muted);margin-top:6px;">
                  Địa chỉ: ${escapeHtml(o.address.recipient)}, ${escapeHtml(o.address.address_line)}, ${escapeHtml(o.address.ward)}, ${escapeHtml(o.address.province)}
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding-top:10px;border-top:1px solid var(--border);">
                <div>Tổng cộng: <strong style="color:var(--accent);font-size:1.05rem;">${formatVnd(o.total)}</strong></div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  ${nextActions
                    .map(
                      (act) =>
                        `<button class="btn ${act.cls} btn-sm" data-ord-id="${o.id}" data-next-st="${act.status}">${act.label}</button>`
                    )
                    .join('')}
                  ${
                    canMarkPaid
                      ? `<button class="btn btn-outline btn-sm" data-mark-paid="${o.id}">Xác nhận đã thu COD</button>`
                      : ''
                  }
                </div>
              </div>
            </div>`;
        })
        .join('')}
    `;

    document.getElementById('adm-ord-filter').addEventListener('change', (e) => {
      orderFilterStatus = e.target.value;
      loadTabContent();
    });

    el.querySelectorAll('[data-next-st]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-ord-id'));
        const nextSt = btn.getAttribute('data-next-st');
        try {
          await apiRequest(`/api/admin/orders/${id}/status`, {
            method: 'PATCH',
            body: { status: nextSt },
          });
          showToast(`Đã chuyển đơn hàng sang ${nextSt}`, 'success');
          loadTabContent();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    el.querySelectorAll('[data-mark-paid]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-mark-paid'));
        try {
          await apiRequest(`/api/admin/orders/${id}/payment`, { method: 'PATCH' });
          showToast('Đã xác nhận thu tiền COD', 'success');
          loadTabContent();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  // ================= CUSTOMERS =================
  async function renderCustomers(el) {
    const data = await apiRequest('/api/admin/customers');
    const customers = data.customers || [];

    el.innerHTML = `
      <h1 class="section-title" style="margin-bottom:20px;">Danh sách khách hàng (${customers.length})</h1>
      <div class="card">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>ID</th><th>Họ tên</th><th>Email</th><th>SĐT</th><th>Số đơn</th><th>Tổng chi tiêu</th><th>Ngày tạo</th></tr></thead>
            <tbody>
              ${customers
                .map(
                  (c) => `
                <tr>
                  <td>${c.id}</td>
                  <td><strong>${escapeHtml(c.full_name)}</strong></td>
                  <td>${escapeHtml(c.email)}</td>
                  <td>${escapeHtml(c.phone)}</td>
                  <td>${c.order_count}</td>
                  <td><strong>${formatVnd(c.total_spent)}</strong></td>
                  <td>${escapeHtml(c.created_at)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ================= PROMOTIONS =================
  async function renderPromotions(el) {
    const data = await apiRequest('/api/admin/promotions');
    const promotions = data.promotions || [];

    el.innerHTML = `
      <h1 class="section-title" style="margin-bottom:20px;">Quản lý mã khuyến mãi</h1>
      <div class="split-layout">
        <div class="card">
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Mã</th><th>Loại / Giá trị</th><th>Đơn tối thiểu</th><th>Đã dùng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
              <tbody>
                ${promotions
                  .map(
                    (p) => `
                  <tr>
                    <td><strong>${escapeHtml(p.code)}</strong></td>
                    <td>${p.discount_type === 'PERCENT' ? `${p.discount_value}%` : formatVnd(p.discount_value)}</td>
                    <td>${formatVnd(p.min_order_amount)}</td>
                    <td>${p.used_count} / ${p.usage_limit}</td>
                    <td><span class="status-pill ${p.status === 'ACTIVE' ? 'badge-in' : 'badge-out'}">${p.status}</span></td>
                    <td><button class="btn btn-outline btn-sm" data-promo-toggle="${p.id}" data-status="${p.status}">${p.status === 'ACTIVE' ? 'Tạm ngừng' : 'Kích hoạt'}</button></td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 style="margin-top:0;">Tạo mã giảm giá mới</h3>
          <form id="adm-promo-form">
            <div class="form-group"><label>Mã Code</label><input id="pr-code" class="form-control" required placeholder="SALE20" /></div>
            <div class="form-row">
              <div class="form-group">
                <label>Loại giảm</label>
                <select id="pr-type" class="form-control">
                  <option value="PERCENT">Phần trăm (%)</option>
                  <option value="FIXED">Số tiền cố định (VNĐ)</option>
                </select>
              </div>
              <div class="form-group"><label>Giá trị giảm</label><input id="pr-val" class="form-control" type="number" min="1" required /></div>
            </div>
            <div class="form-row">
              <div class="form-group"><label>Đơn tối thiểu</label><input id="pr-min" class="form-control" type="number" min="0" value="0" /></div>
              <div class="form-group"><label>Giới hạn lượt</label><input id="pr-limit" class="form-control" type="number" min="1" value="100" /></div>
            </div>
            <div class="form-row">
              <div class="form-group"><label>Bắt đầu</label><input id="pr-start" class="form-control" type="date" required /></div>
              <div class="form-group"><label>Kết thúc</label><input id="pr-end" class="form-control" type="date" required /></div>
            </div>
            <button type="submit" class="btn btn-primary btn-block">Tạo mã khuyến mãi</button>
          </form>
        </div>
      </div>
    `;

    const today = new Date().toISOString().slice(0, 10);
    const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    document.getElementById('pr-start').value = today;
    document.getElementById('pr-end').value = nextMonth;

    document.getElementById('adm-promo-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiRequest('/api/admin/promotions', {
          method: 'POST',
          body: {
            code: document.getElementById('pr-code').value,
            discount_type: document.getElementById('pr-type').value,
            discount_value: Number(document.getElementById('pr-val').value),
            min_order_amount: Number(document.getElementById('pr-min').value),
            usage_limit: Number(document.getElementById('pr-limit').value),
            starts_at: document.getElementById('pr-start').value + 'T00:00:00.000Z',
            ends_at: document.getElementById('pr-end').value + 'T23:59:59.000Z',
          },
        });
        showToast('Tạo mã giảm giá thành công', 'success');
        loadTabContent();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    el.querySelectorAll('[data-promo-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-promo-toggle'));
        const cur = btn.getAttribute('data-status');
        try {
          await apiRequest(`/api/admin/promotions/${id}`, {
            method: 'PUT',
            body: { status: cur === 'ACTIVE' ? 'HIDDEN' : 'ACTIVE' },
          });
          loadTabContent();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  init();
})();
