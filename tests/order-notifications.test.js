const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('đặt hàng tạo thông báo và khách hàng có thể đánh dấu đã đọc', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const token = login.data.token;
  const before = await req('GET', '/api/notifications', { token });
  const product = await req('GET', '/api/products/ao-polo-pique-det-bo-co');
  const variant = product.data.product.variants.find((item) => item.sku === 'AM-PL01-DE-M');
  const addresses = await req('GET', '/api/addresses', { token });
  await req('POST', '/api/cart/items', { token, body: { variant_id: variant.id, quantity: 1 } });
  const order = await req('POST', '/api/orders', {
    token,
    body: { address_id: addresses.data.addresses[0].id, payment_method: 'COD' },
  });
  expect(order.status).toBe(201);

  const notifications = await req('GET', '/api/notifications', { token });
  expect(notifications.status).toBe(200);
  expect(notifications.data.unread_count).toBe(before.data.unread_count + 1);
  expect(notifications.data.notifications.some((item) => item.order_id === order.data.order.id)).toBe(true);
  const markRead = await req('PATCH', '/api/notifications/all/read', { token });
  expect(markRead.status).toBe(200);
  const afterRead = await req('GET', '/api/notifications', { token });
  expect(afterRead.data.unread_count).toBe(0);
});
