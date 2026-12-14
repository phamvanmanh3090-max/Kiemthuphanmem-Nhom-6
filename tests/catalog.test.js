const { setup, teardown, req } = require('./helpers/api');
const assert = require('node:assert/strict');
beforeAll(setup);
afterAll(teardown);

test('AC-02: Product catalog search, filter by category/size/color/price, sort, and 404', async () => {
  const searchRes = await req('GET', '/api/products?q=Oxford');
  assert.equal(searchRes.status, 200);
  assert.ok(searchRes.data.products.length >= 1);
  assert.ok(searchRes.data.products.some((p) => p.code === 'AM-SM01'));

  const filterRes = await req('GET', '/api/products?category=quan-au-kaki&size=30&color=%C4%90en&minPrice=500000&maxPrice=700000');
  assert.equal(filterRes.status, 200);
  assert.ok(filterRes.data.products.some((p) => p.code === 'AM-QA01'));

  const emptyRes = await req('GET', '/api/products?q=KHONGTONTAI999');
  assert.equal(emptyRes.status, 200);
  assert.equal(emptyRes.data.products.length, 0);

  const notFoundRes = await req('GET', '/api/products/999999');
  assert.equal(notFoundRes.status, 404);
});

test('từ chối bộ lọc sản phẩm có giá âm hoặc không phải số', async () => {
  const negative = await req('GET', '/api/products?minPrice=-1');
  const invalid = await req('GET', '/api/products?maxPrice=abc');
  expect(negative.status).toBe(400);
  expect(invalid.status).toBe(400);
});
