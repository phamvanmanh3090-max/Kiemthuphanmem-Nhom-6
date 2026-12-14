const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('quản trị xem dashboard, cập nhật trạng thái đơn và từ chối chuyển trạng thái sai', async () => {
  const adminLogin = await req('POST', '/api/auth/login', { body: { email: 'admin@anhmen.vn', password: 'Admin123' } });
  const customerLogin = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const adminToken = adminLogin.data.token;
  const customerToken = customerLogin.data.token;

  const dashboard = await req('GET', '/api/admin/dashboard', { token: adminToken });
  expect(dashboard.status).toBe(200);
  const invalidStock = await req('PUT', '/api/admin/variants/1/stock', { token: adminToken, body: { stock_quantity: -5 } });
  expect(invalidStock.status).toBe(400);

  const product = await req('GET', '/api/products/ao-polo-pique-det-bo-co');
  const variant = product.data.product.variants.find((v) => v.sku === 'AM-PL01-DE-M');
  const addresses = await req('GET', '/api/addresses', { token: customerToken });
  await req('POST', '/api/cart/items', { token: customerToken, body: { variant_id: variant.id, quantity: 1 } });
  const created = await req('POST', '/api/orders', { token: customerToken, body: { address_id: addresses.data.addresses[0].id, payment_method: 'COD' } });
  expect(created.status).toBe(201);
  const orderId = created.data.order.id;

  for (const status of ['CONFIRMED', 'PROCESSING', 'SHIPPING', 'DELIVERED']) {
    const result = await req('PATCH', `/api/admin/orders/${orderId}/status`, { token: adminToken, body: { status } });
    expect(result.status).toBe(200);
    expect(result.data.order.status).toBe(status);
  }
  const invalidTransition = await req('PATCH', `/api/admin/orders/${orderId}/status`, { token: adminToken, body: { status: 'PENDING' } });
  expect(invalidTransition.status).toBe(409);
});


