const { setup, teardown, req } = require('./helpers/api');
const assert = require('node:assert/strict');
beforeAll(setup);
afterAll(teardown);

test('AC-05, AC-07, AC-08, BR-05, BR-11: COD Order lifecycle, price snapshot, cancel & ownership isolation', async () => {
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

  const loginAdmin = await req('POST', '/api/auth/login', {
    body: { email: 'admin@anhmen.vn', password: 'Admin123' },
  });
  const tokenAdmin = loginAdmin.data.token;

  const detail = await req('GET', '/api/products/ao-polo-pique-det-bo-co');
  const variant = detail.data.product.variants.find((v) => v.sku === 'AM-PL01-DE-M');
  const initialStock = variant.stock_quantity;

  // Missing address -> 400
  await req('POST', '/api/cart/items', { token: tokenA, body: { variant_id: variant.id, quantity: 2 } });
  const missingAddr = await req('POST', '/api/orders', { token: tokenA, body: { payment_method: 'COD' } });
  assert.equal(missingAddr.status, 400);

  // Get A's address & place order with promo ANHMEN10
  const addrs = await req('GET', '/api/addresses', { token: tokenA });
  const addrId = addrs.data.addresses[0].id;

  const orderRes = await req('POST', '/api/orders', {
    token: tokenA,
    body: { address_id: addrId, payment_method: 'COD', promotion_code: 'ANHMEN10' },
  });
  assert.equal(orderRes.status, 201);
  const order = orderRes.data.order;
  assert.equal(order.status, 'PENDING');
  assert.equal(order.payment.status, 'UNPAID');
  assert.equal(order.subtotal, variant.price * 2);
  assert.equal(order.discount, Math.floor(variant.price * 2 * 0.1));

  // Verify stock deducted
  const detailAfterOrder = await req('GET', '/api/products/ao-polo-pique-det-bo-co');
  const variantAfterOrder = detailAfterOrder.data.product.variants.find((v) => v.id === variant.id);
  assert.equal(variantAfterOrder.stock_quantity, initialStock - 2);

  // BR-05: Admin changes variant price -> historical order_items unit_price must NOT change
  await req('PUT', `/api/admin/variants/${variant.id}/stock`, {
    token: tokenAdmin,
    body: { price: variant.price + 100000 },
  });
  const orderFetchA = await req('GET', `/api/orders/${order.id}`, { token: tokenA });
  assert.equal(orderFetchA.status, 200);
  assert.equal(orderFetchA.data.order.items[0].unit_price, variant.price);

  // Restore original price
  await req('PUT', `/api/admin/variants/${variant.id}/stock`, {
    token: tokenAdmin,
    body: { price: variant.price },
  });

  // AC-08: Customer B cannot view or cancel Customer A's order -> 403
  const viewByB = await req('GET', `/api/orders/${order.id}`, { token: tokenB });
  assert.equal(viewByB.status, 403);
  const cancelByB = await req('PATCH', `/api/orders/${order.id}/cancel`, { token: tokenB });
  assert.equal(cancelByB.status, 403);

  // AC-07 & BR-11: Customer A cancels PENDING order -> stock restored once
  const cancelRes = await req('PATCH', `/api/orders/${order.id}/cancel`, { token: tokenA });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.order.status, 'CANCELLED');

  // Double cancel -> 409, stock NOT restored twice
  const doubleCancel = await req('PATCH', `/api/orders/${order.id}/cancel`, { token: tokenA });
  assert.equal(doubleCancel.status, 409);

  const detailAfterCancel = await req('GET', '/api/products/ao-polo-pique-det-bo-co');
  const variantAfterCancel = detailAfterCancel.data.product.variants.find((v) => v.id === variant.id);
  assert.equal(variantAfterCancel.stock_quantity, initialStock);
});
