const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('thêm sản phẩm vào yêu thích, không tạo bản ghi trùng và xóa được', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const token = login.data.token;
  const product = await req('GET', '/api/products/ao-so-mi-oxford-dai-tay-classic');
  const productId = product.data.product.id;
  expect((await req('POST', `/api/wishlist/${productId}`, { token })).status).toBe(201);
  expect((await req('POST', `/api/wishlist/${productId}`, { token })).status).toBe(201);
  const list = await req('GET', '/api/wishlist', { token });
  expect(list.status).toBe(200);
  expect(list.data.items.filter((item) => item.id === productId)).toHaveLength(1);
  expect((await req('DELETE', `/api/wishlist/${productId}`, { token })).status).toBe(200);
  const afterDelete = await req('GET', '/api/wishlist', { token });
  expect(afterDelete.data.items).toHaveLength(0);
});

test('không thêm sản phẩm không tồn tại vào danh sách yêu thích', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('POST', '/api/wishlist/999999', { token: login.data.token });
  expect(result.status).toBe(404);
});
