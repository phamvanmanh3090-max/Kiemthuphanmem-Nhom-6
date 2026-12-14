const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('đăng nhập hợp lệ trả về token và thông tin tài khoản', async () => {
  const result = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  expect(result.status).toBe(200);
  expect(result.data.token).toBeTruthy();
  expect(result.data.user.email).toBe('khachhang@anhmen.vn');
});

test('đăng nhập từ chối mật khẩu không chính xác', async () => {
  const result = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'WrongPassword1' } });
  expect(result.status).toBe(401);
});
