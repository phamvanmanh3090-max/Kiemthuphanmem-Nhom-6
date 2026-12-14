const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { connectDB, sql } = require('../config/dbConfig');
const nodemailer = require('nodemailer');
const {
    configureSqlMocks,
    createMockRequest,
    createMockResponse,
    createMockTransaction
} = require('./helpers/mockDb');
const authController = require('../controllers/authController');
const mockTransporter = nodemailer.createTransport.mock.results[0].value;

jest.mock('../config/dbConfig', () => ({
    connectDB: jest.fn(),
    sql: {
        VarChar: 'VarChar',
        NVarChar: 'NVarChar',
        Int: 'Int',
        Transaction: jest.fn(),
        Request: jest.fn()
    }
}));

jest.mock('nodemailer', () => ({
    createTransport: jest.fn(() => ({ sendMail: jest.fn() }))
}));

describe('authController', () => {
    let response;
    let requests;
    let transaction;

    beforeEach(() => {
        jest.restoreAllMocks();
        jest.clearAllMocks();
        response = createMockResponse();
        requests = [createMockRequest(), createMockRequest(), createMockRequest()];
        transaction = createMockTransaction(createMockRequest());
        configureSqlMocks(sql, requests, transaction);
        connectDB.mockResolvedValue({
            request: jest.fn().mockReturnValue(requests[0]),
            transaction: jest.fn().mockReturnValue(transaction)
        });
    });

    describe('register', () => {
        const validBody = {
            HoTen: 'Test User',
            Email: 'test@example.com',
            SoDienThoai: '0123456789',
            MatKhau: 'Strong!123',
            ConfirmMatKhau: 'Strong!123'
        };

        test.each([
            [{ ...validBody, HoTen: '' }, 'Vui lòng điền đầy đủ thông tin!'],
            [{ ...validBody, SoDienThoai: '123' }, 'Số điện thoại không hợp lệ!'],
            [{ ...validBody, Email: 'invalid' }, 'Email không đúng định dạng (name@example.com)!'],
            [{ ...validBody, MatKhau: 'weak' }, 'Mật khẩu phải ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt!'],
            [{ ...validBody, ConfirmMatKhau: 'Other!123' }, 'Mật khẩu xác nhận không khớp!']
        ])('rejects invalid input', async (body, message) => {
            await authController.register({ body }, response);

            expect(response.status).toHaveBeenCalledWith(400);
            expect(response.json).toHaveBeenCalledWith({ message });
            expect(connectDB).not.toHaveBeenCalled();
        });

        test('rolls back when the email is already registered', async () => {
            const checkRequest = createMockRequest();
            configureSqlMocks(sql, [checkRequest], transaction);
            checkRequest.query.mockResolvedValueOnce({ recordset: [{ Email: validBody.Email }] });

            await authController.register({ body: validBody }, response);

            expect(response.status).toHaveBeenCalledWith(500);
            expect(response.json).toHaveBeenCalledWith({
                message: 'Email đã tồn tại trong hệ thống!'
            });
            expect(transaction.rollback).toHaveBeenCalledTimes(1);
        });

        test('creates a user and cart inside one transaction', async () => {
            const checkRequest = createMockRequest();
            const userRequest = createMockRequest();
            const cartRequest = createMockRequest();
            configureSqlMocks(sql, [checkRequest, userRequest, cartRequest], transaction);
            checkRequest.query.mockResolvedValueOnce({ recordset: [] });
            userRequest.query.mockResolvedValueOnce({ recordset: [{ MaNguoiDung: 42 }] });
            cartRequest.query.mockResolvedValueOnce({});
            jest.spyOn(bcrypt, 'genSalt').mockResolvedValue('salt');
            jest.spyOn(bcrypt, 'hash').mockResolvedValue('hashed-password');

            await authController.register({ body: validBody }, response);

            expect(transaction.commit).toHaveBeenCalledTimes(1);
            expect(response.status).toHaveBeenCalledWith(201);
            expect(response.json).toHaveBeenCalledWith({
                message: 'Đăng ký thành công!',
                userId: 42
            });
        });
    });

    describe('login', () => {
        test.each([
            [{ Email: '', MatKhau: 'password' }, 'Vui lòng nhập đầy đủ Email và Mật khẩu!'],
            [{ Email: 'invalid', MatKhau: 'password' }, 'Email không đúng định dạng!']
        ])('rejects invalid input', async (body, message) => {
            await authController.login({ body }, response);

            expect(response.status).toHaveBeenCalledWith(400);
            expect(response.json).toHaveBeenCalledWith({ message });
        });

        test.each([
            [[], false],
            [[{ MaNguoiDung: 1, MatKhau: 'hash', VaiTro: 'User' }], false]
        ])('rejects a missing user or wrong password', async (recordset, matches) => {
            const request = createMockRequest();
            request.query.mockResolvedValueOnce({ recordset });
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(request) });
            jest.spyOn(bcrypt, 'compare').mockResolvedValue(matches);

            await authController.login({
                body: { Email: 'user@example.com', MatKhau: 'password' }
            }, response);

            expect(response.status).toHaveBeenCalledWith(400);
            expect(response.json).toHaveBeenCalledWith({
                message: 'Email hoặc mật khẩu không đúng'
            });
        });

        test('returns a signed token and user details', async () => {
            const request = createMockRequest();
            request.query.mockResolvedValueOnce({
                recordset: [{
                    MaNguoiDung: 9,
                    HoTen: 'Test User',
                    VaiTro: 'User',
                    MatKhau: 'hash'
                }]
            });
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(request) });
            jest.spyOn(bcrypt, 'compare').mockResolvedValue(true);
            jest.spyOn(jwt, 'sign').mockReturnValue('signed-token');

            await authController.login({
                body: { Email: 'user@example.com', MatKhau: 'password' }
            }, response);

            expect(response.json).toHaveBeenCalledWith({
                token: 'signed-token',
                user: { id: 9, name: 'Test User', role: 'User' }
            });
        });

        test('returns 500 when the database lookup fails', async () => {
            connectDB.mockRejectedValueOnce(new Error('database unavailable'));
            await authController.login({
                body: { Email: 'user@example.com', MatKhau: 'password' }
            }, response);
            expect(response.status).toHaveBeenCalledWith(500);
        });
    });

    describe('forgotPassword and resetPassword', () => {
        test('returns 404 when the account email is unknown', async () => {
            const request = createMockRequest();
            request.query.mockResolvedValueOnce({ recordset: [] });
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(request) });

            await authController.forgotPassword({ body: { email: 'unknown@example.com' } }, response);

            expect(response.status).toHaveBeenCalledWith(404);
            expect(response.json).toHaveBeenCalledWith({
                success: false,
                message: 'Email không tồn tại trong hệ thống!'
            });
        });

        test.each([false, true])(
            'sends OTP email and falls back to development response on mail error=%s',
            async mailFails => {
                const originalEmail = process.env.EMAIL_USER;
                process.env.EMAIL_USER = 'test-sender@example.com';
                mockTransporter.sendMail.mockImplementation(
                    mailFails
                        ? () => Promise.reject(new Error('SMTP unavailable'))
                        : () => Promise.resolve({})
                );
                const lookupRequest = createMockRequest();
                lookupRequest.query.mockResolvedValueOnce({
                    recordset: [{ MaNguoiDung: 43, HoTen: 'Test User' }]
                });
                connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(lookupRequest) });
                jest.spyOn(console, 'log').mockImplementation(() => {});
                jest.spyOn(console, 'error').mockImplementation(() => {});

                await authController.forgotPassword({
                    body: { email: `mail-${Date.now()}@example.com` }
                }, response);

                expect(mockTransporter.sendMail).toHaveBeenCalledTimes(1);
                const payload = response.json.mock.calls[0][0];
                if (originalEmail === undefined) {
                    delete process.env.EMAIL_USER;
                } else {
                    process.env.EMAIL_USER = originalEmail;
                }
                expect(payload.success).toBe(true);
                expect(payload.devMode).toBe(mailFails ? true : undefined);
            }
        );

        test('returns a controlled error when OTP account lookup fails', async () => {
            connectDB.mockRejectedValueOnce(new Error('database unavailable'));
            jest.spyOn(console, 'error').mockImplementation(() => {});
            await authController.forgotPassword({
                body: { email: 'error@example.com' }
            }, response);
            expect(response.status).toHaveBeenCalledWith(500);
            expect(response.json).toHaveBeenCalledWith({
                success: false,
                message: 'Có lỗi xảy ra khi gửi email. Vui lòng thử lại!'
            });
        });

        test('issues a development OTP and resets the password once', async () => {
            const email = `otp-${Date.now()}@example.com`;
            const lookupRequest = createMockRequest();
            lookupRequest.query.mockResolvedValueOnce({
                recordset: [{ MaNguoiDung: 42, HoTen: 'Test User' }]
            });
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(lookupRequest) });
            const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

            await authController.forgotPassword({ body: { email } }, response);

            const otp = response.json.mock.calls[0][0].otp;
            expect(otp).toMatch(/^\d{6}$/);

            const updateRequest = createMockRequest();
            updateRequest.query.mockResolvedValueOnce({});
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(updateRequest) });
            jest.spyOn(bcrypt, 'genSalt').mockResolvedValue('salt');
            jest.spyOn(bcrypt, 'hash').mockResolvedValue('new-hash');
            const resetResponse = createMockResponse();

            await authController.resetPassword({
                body: { email, otp, newPassword: 'new-password' }
            }, resetResponse);

            expect(resetResponse.json).toHaveBeenCalledWith({
                success: true,
                message: 'Đổi mật khẩu thành công!'
            });
            consoleSpy.mockRestore();
        });

        test('rejects an unknown or incorrect OTP', async () => {
            const responseForUnknown = createMockResponse();
            await authController.resetPassword({
                body: { email: 'missing@example.com', otp: '000000', newPassword: 'pass' }
            }, responseForUnknown);
            expect(responseForUnknown.status).toHaveBeenCalledWith(400);

            const email = `wrong-${Date.now()}@example.com`;
            const lookupRequest = createMockRequest();
            lookupRequest.query.mockResolvedValueOnce({
                recordset: [{ MaNguoiDung: 8, HoTen: 'Test User' }]
            });
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(lookupRequest) });
            const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
            const issueResponse = createMockResponse();
            await authController.forgotPassword({ body: { email } }, issueResponse);

            const wrongResponse = createMockResponse();
            await authController.resetPassword({
                body: { email, otp: 'wrong', newPassword: 'pass' }
            }, wrongResponse);
            expect(wrongResponse.status).toHaveBeenCalledWith(400);
            consoleSpy.mockRestore();
        });

        test('rejects expired OTPs and reports password update failures', async () => {
            const originalEmail = process.env.EMAIL_USER;
            delete process.env.EMAIL_USER;
            jest.useFakeTimers().setSystemTime(new Date('2026-06-15T12:00:00Z'));
            jest.spyOn(console, 'log').mockImplementation(() => {});
            const email = 'expired@example.com';
            const lookupRequest = createMockRequest();
            lookupRequest.query.mockResolvedValueOnce({
                recordset: [{ MaNguoiDung: 9, HoTen: 'Test User' }]
            });
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(lookupRequest) });
            const issueResponse = createMockResponse();
            await authController.forgotPassword({ body: { email } }, issueResponse);
            const otp = issueResponse.json.mock.calls[0][0].otp;
            jest.advanceTimersByTime(5 * 60 * 1000 + 1);

            const expiredResponse = createMockResponse();
            await authController.resetPassword({
                body: { email, otp, newPassword: 'new-password' }
            }, expiredResponse);
            expect(expiredResponse.status).toHaveBeenCalledWith(400);

            jest.useRealTimers();
            delete process.env.EMAIL_USER;

            const nextEmail = 'reset-error@example.com';
            const nextLookupRequest = createMockRequest();
            nextLookupRequest.query.mockResolvedValueOnce({
                recordset: [{ MaNguoiDung: 10, HoTen: 'Test User' }]
            });
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(nextLookupRequest) });
            const nextIssueResponse = createMockResponse();
            await authController.forgotPassword({ body: { email: nextEmail } }, nextIssueResponse);
            const nextOtp = nextIssueResponse.json.mock.calls[0][0].otp;
            const updateRequest = createMockRequest();
            updateRequest.query.mockRejectedValueOnce(new Error('update failed'));
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(updateRequest) });
            jest.spyOn(bcrypt, 'genSalt').mockResolvedValue('salt');
            jest.spyOn(bcrypt, 'hash').mockResolvedValue('hash');
            jest.spyOn(console, 'error').mockImplementation(() => {});
            const errorResponse = createMockResponse();
            await authController.resetPassword({
                body: { email: nextEmail, otp: nextOtp, newPassword: 'password' }
            }, errorResponse);
            expect(errorResponse.status).toHaveBeenCalledWith(500);
            if (originalEmail !== undefined) process.env.EMAIL_USER = originalEmail;
        });
    });
});
