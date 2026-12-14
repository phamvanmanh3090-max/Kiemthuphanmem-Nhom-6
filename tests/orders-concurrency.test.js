const { setup, teardown, req } = require('./helpers/api');
const assert = require('node:assert/strict');
beforeAll(setup);
afterAll(teardown);

test('AC-06: Concurrent orders for last stock item prevent negative inventory', async () => {
  const loginAdmin = await req('POST', '/api/auth/login', {
    body: { email: 'admin@anhmen.vn', password: 'Admin123' },
  });
  const tokenAdmin = loginAdmin.data.token;

  const loginA = await req('POST', '/api/auth/login', {
    body: { email: 'khachhang@anhmen.vn', password: 'Customer123' },
  });
  const tokenA = loginA.data.token;

  await req('POST', '/api/auth/register', {
    body: { full_name: 'Trần Văn Bình', email: 'binh@anhmen.vn', phone: '0912345678', password: 'Password1' },
  });

  const loginB = await req('POST', '/api/auth/login', {
    body: { email: 'binh@anhmen.vn', password: 'Password1' },
  });
  const tokenB = loginB.data.token;

  // Create address for B
  const addrB = await req('POST', '/api/addresses', {
    token: tokenB,
    body: {
      recipient: 'Trần Văn Bình',
      phone: '0912345678',
      address_line: '45 Lê Lợi',
      ward: 'Phường Bến Thành',
      province: 'TP. Hồ Chí Minh',
    },
  });
  const addrA = await req('GET', '/api/addresses', { token: tokenA });

  // Pick variant AM-BZ01-XA-XL and set stock = 1
  const detail = await req('GET', '/api/products/ao-blazer-nam-2-khuy');
  const vLast = detail.data.product.variants.find((v) => v.sku === 'AM-BZ01-XA-XL');
  await req('PUT', `/api/admin/variants/${vLast.id}/stock`, {
    token: tokenAdmin,
    body: { stock_quantity: 1 },
  });

  // Both A and B add the last 1 unit to their carts
  const cartA = await req('POST', '/api/cart/items', { token: tokenA, body: { variant_id: vLast.id, quantity: 1 } });
  const cartB = await req('POST', '/api/cart/items', { token: tokenB, body: { variant_id: vLast.id, quantity: 1 } });
  assert.equal(cartA.status, 201);
  assert.equal(cartB.status, 201);

  // Fire both checkout requests concurrently
  const [resA, resB] = await Promise.all([
    req('POST', '/api/orders', { token: tokenA, body: { address_id: addrA.data.addresses[0].id, payment_method: 'COD' } }),
    req('POST', '/api/orders', { token: tokenB, body: { address_id: addrB.data.address.id, payment_method: 'COD' } }),
  ]);

  const statuses = [resA.status, resB.status].sort((x, y) => x - y);
  assert.deepEqual(statuses, [201, 409]);

  // Stock must be 0, never negative
  const afterDetail = await req('GET', '/api/products/ao-blazer-nam-2-khuy');
  const vAfter = afterDetail.data.product.variants.find((v) => v.id === vLast.id);
  assert.equal(vAfter.stock_quantity, 0);
});
