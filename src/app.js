const path = require('node:path');
const express = require('express');
const { AppError, notFound } = require('./utils/errors');

const authRoutes = require('./routes/auth');
const catalogRoutes = require('./routes/catalog');
const cartRoutes = require('./routes/cart');
const addressRoutes = require('./routes/addresses');
const orderRoutes = require('./routes/orders');
const customerRoutes = require('./routes/customers');
const promotionRoutes = require('./routes/promotions');
const extrasRoutes = require('./routes/extras');
const adminRoutes = require('./routes/admin');

function createApp() {
  const app = express();

  app.use(express.json({ limit: '1mb' }));

  // Malformed JSON body handler
  app.use((err, _req, _res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return next(new AppError(400, 'Dữ liệu JSON không hợp lệ', 'INVALID_JSON'));
    }
    next(err);
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'anhmen-api' });
  });

  // API Routes matching SRS specification
  app.use('/api/auth', authRoutes);
  app.use('/api', catalogRoutes);
  app.use('/api/cart', cartRoutes);
  app.use('/api/addresses', addressRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/promotions', promotionRoutes);
  app.use('/api', extrasRoutes);
  app.use('/api/admin', adminRoutes);

  // Unknown API endpoints return JSON 404
  app.use('/api', (_req, _res, next) => {
    next(notFound('API endpoint không tồn tại'));
  });

  // Serve static frontend assets
  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  // Separate Admin Portal page (UI-08)
  app.get(['/admin', '/admin/*'], (_req, res) => {
    res.sendFile(path.join(publicDir, 'admin.html'));
  });

  // Storefront fallback
  app.get('*', (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  // Centralized error handler (NFR-07, NFR-08)
  app.use((err, req, res, _next) => {
    const isAppErr = err instanceof AppError || (err && typeof err.statusCode === 'number');
    const statusCode = isAppErr ? err.statusCode : 500;
    const message = isAppErr ? err.message : 'Lỗi hệ thống không mong muốn. Vui lòng thử lại sau.';
    const code = (err && err.code) || (statusCode === 500 ? 'INTERNAL_ERROR' : 'ERROR');

    if (statusCode >= 500) {
      console.error(`[ERROR] ${req.method} ${req.originalUrl}:`, err);
    }

    res.status(statusCode).json({
      message,
      error: {
        code,
        message,
        details: (err && err.details) || null,
      },
    });
  });

  return app;
}

module.exports = { createApp };
