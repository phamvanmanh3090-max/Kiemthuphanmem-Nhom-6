const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('địa chỉ yêu cầu đăng nhập', async () => {
  const result = await req('GET', '/api/addresses');
  expect(result.status).toBe(401);
});

test('từ chối tạo địa chỉ thiếu thông tin hoặc số điện thoại sai', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('POST', '/api/addresses', {
    token: login.data.token,
    body: { recipient: 'A', phone: 'abc', address_line: '12 Nguyễn Huệ', ward: 'Bến Nghé', province: 'TP HCM' },
  });
  expect(result.status).toBe(400);
});

test('tạo, cập nhật và xóa địa chỉ của chính khách hàng', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const token = login.data.token;
  const created = await req('POST', '/api/addresses', {
    token,
    body: { recipient: 'Nguyễn Minh Anh', phone: '090 123 4567', address_line: '12 Nguyễn Huệ', ward: 'Bến Nghé', province: 'TP HCM' },
  });
  expect(created.status).toBe(201);
  expect(created.data.address.phone).toBe('0901234567');
  const updated = await req('PUT', `/api/addresses/${created.data.address.id}`, {
    token,
    body: { recipient: 'Nguyễn Minh Anh', phone: '0901234567', address_line: '99 Lê Lợi', ward: 'Bến Nghé', province: 'TP HCM', is_default: true },
  });
  expect(updated.status).toBe(200);
  expect(updated.data.address.address_line).toBe('99 Lê Lợi');
  const removed = await req('DELETE', `/api/addresses/${created.data.address.id}`, { token });
  expect(removed.status).toBe(200);
});
