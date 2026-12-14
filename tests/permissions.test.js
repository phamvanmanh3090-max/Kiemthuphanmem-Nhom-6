const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('endpoint riêng tư từ chối yêu cầu không có token', async () => {
  const result = await req('GET', '/api/cart');
  expect(result.status).toBe(401);
});

test('khách hàng không được truy cập chức năng quản trị', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('GET', '/api/admin/dashboard', { token: login.data.token });
  expect(result.status).toBe(403);
});
