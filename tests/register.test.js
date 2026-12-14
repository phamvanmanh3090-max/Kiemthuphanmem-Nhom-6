const { setup, teardown, req } = require('./helpers/api');
beforeAll(setup);
afterAll(teardown);

test('đăng ký từ chối email sai định dạng và mật khẩu yếu', async () => {
  const badEmail = await req('POST', '/api/auth/register', { body: { full_name: 'Test User', email: 'not-an-email', phone: '0901234567', password: 'Password1' } });
  expect(badEmail.status).toBe(400);
  const shortPw = await req('POST', '/api/auth/register', { body: { full_name: 'Test User', email: 'shortpw@test.vn', phone: '0901234567', password: '123' } });
  expect(shortPw.status).toBe(400);
});

test('đăng ký thành công và không trả password_hash', async () => {
  const result = await req('POST', '/api/auth/register', { body: { full_name: 'Trần Văn Bình', email: 'binh@anhmen.vn', phone: '0912345678', password: 'Password1' } });
  expect(result.status).toBe(201);
  expect(result.data.token).toBeTruthy();
  expect(result.data.user.role).toBe('CUSTOMER');
  expect(result.data.user.password_hash).toBeUndefined();
});

test('không cho đăng ký email đã được sử dụng', async () => {
  const body = { full_name: 'Trần Văn Bình', email: 'binh@anhmen.vn', phone: '0912345678', password: 'Password1' };
  await req('POST', '/api/auth/register', { body });
  const result = await req('POST', '/api/auth/register', { body });
  expect(result.status).toBe(409);
});
