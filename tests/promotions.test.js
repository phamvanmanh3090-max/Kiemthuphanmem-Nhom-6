const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('kiểm tra mã giảm giá hợp lệ và tính đúng chiết khấu, phí giao hàng', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('POST', '/api/promotions/validate', {
    token: login.data.token,
    body: { code: 'ANHMEN10', subtotal: 400000 },
  });
  expect(result.status).toBe(200);
  expect(result.data.valid).toBe(true);
  expect(result.data.discount).toBe(40000);
  expect(result.data.shipping_fee).toBe(30000);
  expect(result.data.total).toBe(390000);
});

test('từ chối mã giảm giá không tồn tại', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('POST', '/api/promotions/validate', {
    token: login.data.token,
    body: { code: 'KHONGTONTAI', subtotal: 500000 },
  });
  expect(result.status).toBe(404);
});

test('từ chối kiểm tra mã khi đơn hàng có giá trị bằng không', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('POST', '/api/promotions/validate', {
    token: login.data.token,
    body: { code: 'ANHMEN10', subtotal: 0 },
  });
  expect(result.status).toBe(400);
});

test('từ chối mã giảm giá khi giá trị đơn thấp hơn mức tối thiểu', async () => {
  const login = await req('POST', '/api/auth/login', { body: { email: 'khachhang@anhmen.vn', password: 'Customer123' } });
  const result = await req('POST', '/api/promotions/validate', {
    token: login.data.token,
    body: { code: 'ANHMEN10', subtotal: 299999 },
  });
  expect(result.status).toBe(400);
});
