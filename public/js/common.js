(function () {
  const TOKEN_KEY = 'anhmen_token';
  const USER_KEY = 'anhmen_user';

  function formatVnd(amount) {
    const num = Number(amount || 0);
    return num.toLocaleString('vi-VN') + 'đ';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function setSession(token, user, customer) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify({ user, customer: customer || null }));
  }

  function clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  function getSession() {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  async function apiRequest(path, options = {}) {
    const token = getToken();
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(path, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    let data = {};
    try {
      data = await res.json();
    } catch (_) {
      data = {};
    }

    if (!res.ok) {
      const message =
        data.message || (data.error && data.error.message) || `Lỗi HTTP ${res.status}`;
      const err = new Error(message);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3600);
  }

  const ORDER_STATUS_META = {
    PENDING: { label: 'Chờ xác nhận', cls: 'badge-low' },
    CONFIRMED: { label: 'Đã xác nhận', cls: 'badge-info' },
    PROCESSING: { label: 'Đang chuẩn bị', cls: 'badge-info' },
    SHIPPING: { label: 'Đang giao hàng', cls: 'badge-info' },
    DELIVERED: { label: 'Đã giao hàng', cls: 'badge-in' },
    CANCELLED: { label: 'Đã hủy', cls: 'badge-out' },
  };

  function statusBadge(status) {
    const meta = ORDER_STATUS_META[status] || { label: status, cls: 'badge-muted' };
    return `<span class="status-pill ${meta.cls}">${escapeHtml(meta.label)}</span>`;
  }

  function paymentBadge(status) {
    if (status === 'PAID') {
      return '<span class="status-pill badge-in">Đã thanh toán</span>';
    }
    return '<span class="status-pill badge-low">Chưa thu tiền (COD)</span>';
  }

  window.AnhMenCommon = {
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
    ORDER_STATUS_META,
  };
})();
