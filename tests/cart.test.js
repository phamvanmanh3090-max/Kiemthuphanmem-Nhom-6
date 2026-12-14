const { setup, teardown, req } = require('./helpers/api');
const assert = require('node:assert/strict');
beforeAll(setup);
afterAll(teardown);

test('AC-03 & AC-04: Variant stock check and Cart management', async () => {
  const login = await req('POST', '/api/auth/login', {
    body: { email: 'khachhang@anhmen.vn', password: 'Customer123' },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;

  // Find out-of-stock variant AM-SM01-TR-XL
  const detail = await req('GET', '/api/products/ao-so-mi-oxford-dai-tay-classic');
  assert.equal(detail.status, 200);
  const outVariant = detail.data.product.variants.find((v) => v.sku === 'AM-SM01-TR-XL');
  const inVariant = detail.data.product.variants.find((v) => v.sku === 'AM-SM01-TR-M');
  assert.equal(outVariant.stock_quantity, 0);

  // Adding out-of-stock variant -> 409
  const addOut = await req('POST', '/api/cart/items', {
    token,
    body: { variant_id: outVariant.id, quantity: 1 },
  });
  assert.equal(addOut.status, 409);

  // Adding negative quantity -> 400
  const addNeg = await req('POST', '/api/cart/items', {
    token,
    body: { variant_id: inVariant.id, quantity: -2 },
  });
  assert.equal(addNeg.status, 400);

  // Adding exceeding stock -> 409
  const addOver = await req('POST', '/api/cart/items', {
    token,
    body: { variant_id: inVariant.id, quantity: inVariant.stock_quantity + 5 },
  });
  assert.equal(addOver.status, 409);

  // Add valid item -> 201
  const addOk = await req('POST', '/api/cart/items', {
    token,
    body: { variant_id: inVariant.id, quantity: 2 },
  });
  assert.equal(addOk.status, 201);
  assert.equal(addOk.data.total_quantity, 2);
  assert.equal(addOk.data.subtotal, inVariant.price * 2);

  // Update quantity -> 200
  const itemId = addOk.data.items[0].id;
  const patchRes = await req('PATCH', `/api/cart/items/${itemId}`, {
    token,
    body: { quantity: 3 },
  });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.data.subtotal, inVariant.price * 3);

  // Delete cart item -> 200
  const delRes = await req('DELETE', `/api/cart/items/${itemId}`, { token });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.data.items.length, 0);
});
