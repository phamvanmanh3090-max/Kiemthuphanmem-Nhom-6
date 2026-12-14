const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('từ chối đổi mật khẩu khi mật khẩu hiện tại không đúng', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('PUT', '/api/customers/change-password', {
    token: login.data.token,
    body: { current_password: 'WrongPass1', new_password: 'NewPass123' },
  });
  expect(result.status).toBe(401);
});

test('từ chối mật khẩu mới trùng mật khẩu hiện tại', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('PUT', '/api/customers/change-password', {
    token: login.data.token,
    body: { current_password: 'Customer123', new_password: 'Customer123' },
  });
  expect(result.status).toBe(400);
});

test('đổi mật khẩu thành công và dùng mật khẩu mới để đăng nhập', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('PUT', '/api/customers/change-password', {
    token: login.data.token,
    body: { current_password: 'Customer123', new_password: 'NewCustomer123' },
  });
  expect(result.status).toBe(200);
  const oldPasswordLogin = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const newPasswordLogin = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'NewCustomer123' } });
  expect(oldPasswordLogin.status).toBe(401);
  expect(newPasswordLogin.status).toBe(200);
});
