const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('đăng xuất thu hồi token và chặn token đó dùng tiếp', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const token = login.data.token;
  const logout = await req('POST', '/api/auth/logout', { token });
  expect(logout.status).toBe(200);
  const me = await req('GET', '/api/auth/me', { token });
  expect(me.status).toBe(401);
});
