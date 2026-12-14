const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('khách hàng không thể sửa hoặc xóa địa chỉ của người khác', async () => {
  const ownerLogin = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const ownerAddresses = await req('GET', '/api/addresses', { token: ownerLogin.data.token });
  const addressId = ownerAddresses.data.addresses[0].id;
  const otherRegister = await req('POST', '/api/auth/register', {
    body: { full_name: 'Khách hàng khác', email: 'other@test.vn', phone: '0911111111', password: 'Other123' },
  });
  const update = await req('PUT', `/api/addresses/${addressId}`, {
    token: otherRegister.data.token,
    body: { recipient: 'Khách khác', phone: '0911111111', address_line: '22 Lê Lợi', ward: 'Bến Thành', province: 'TP HCM' },
  });
  const remove = await req('DELETE', `/api/addresses/${addressId}`, { token: otherRegister.data.token });
  expect(update.status).toBe(403);
  expect(remove.status).toBe(403);
});
