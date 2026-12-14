const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('khách hàng xem hồ sơ cá nhân', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('GET', '/api/customers/profile', { token: login.data.token });
  expect(result.status).toBe(200);
  expect(result.data.customer.full_name).toBe('Nguyễn Minh Anh');
});

test('cập nhật hồ sơ hợp lệ và từ chối dữ liệu không hợp lệ', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const token = login.data.token;
  const invalid = await req('PUT', '/api/customers/profile', { token, body: { full_name: 'A', phone: 'invalid' } });
  expect(invalid.status).toBe(400);
  const updated = await req('PUT', '/api/customers/profile', { token, body: { full_name: 'Minh Anh mới', phone: '090 111 2233' } });
  expect(updated.status).toBe(200);
  expect(updated.data.customer.full_name).toBe('Minh Anh mới');
  expect(updated.data.customer.phone).toBe('0901112233');
});
