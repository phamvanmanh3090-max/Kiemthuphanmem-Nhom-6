const { connectDB, sql } = require('../config/dbConfig');
const {
    configureSqlMocks,
    createMockRequest,
    createMockResponse,
    createMockTransaction
} = require('./helpers/mockDb');
const order = require('../controllers/orderController');

jest.mock('../config/dbConfig', () => ({
    connectDB: jest.fn(),
    sql: {
        VarChar: 'VarChar',
        NVarChar: 'NVarChar',
        Int: 'Int',
        Decimal: 'Decimal',
        Transaction: jest.fn(),
        Request: jest.fn()
    }
}));

describe('orderController', () => {
    let response;
    let pool;
    let transaction;

    beforeEach(() => {
        jest.restoreAllMocks();
        jest.clearAllMocks();
        response = createMockResponse();
        transaction = createMockTransaction(createMockRequest());
        pool = {};
        connectDB.mockResolvedValue(pool);
        sql.Transaction.mockImplementation(() => transaction);
        jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    describe('checkCoupon', () => {
        beforeEach(() => {
            jest.useFakeTimers().setSystemTime(new Date('2026-06-15T12:00:00Z'));
        });

        afterEach(() => jest.useRealTimers());

        test('validates input and handles coupons that are missing, early, expired, exhausted, or below minimum', async () => {
            await order.checkCoupon({ body: {} }, response);
            expect(response.status).toHaveBeenCalledWith(400);

            const request = createMockRequest();
            request.query
                .mockResolvedValueOnce({ recordset: [] })
                .mockResolvedValueOnce({
                    recordset: [{
                        NgayBatDau: '2026-06-16',
                        NgayKetThuc: '2026-06-20',
                        SoLuong: 1
                    }]
                })
                .mockResolvedValueOnce({
                    recordset: [{
                        NgayBatDau: '2026-06-01',
                        NgayKetThuc: '2026-06-14',
                        SoLuong: 1
                    }]
                })
                .mockResolvedValueOnce({
                    recordset: [{
                        NgayBatDau: '2026-06-01',
                        NgayKetThuc: '2026-06-20',
                        SoLuong: 0
                    }]
                })
                .mockResolvedValueOnce({
                    recordset: [{
                        NgayBatDau: '2026-06-01',
                        NgayKetThuc: '2026-06-20',
                        SoLuong: 1,
                        DonHangToiThieu: 1000
                    }]
                });
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(request) });

            const cases = [
                ['Mã giảm giá không tồn tại!'],
                ['Mã giảm giá chưa đến ngày sử dụng!'],
                ['Mã giảm giá đã hết hạn!'],
                ['Mã giảm giá đã hết lượt sử dụng!'],
                ['Đơn hàng tối thiểu']
            ];
            for (const [expectedMessage] of cases) {
                const caseResponse = createMockResponse();
                await order.checkCoupon({
                    body: { code: 'sale', totalOrderValue: 100 }
                }, caseResponse);
                expect(caseResponse.json.mock.calls[0][0].message).toContain(expectedMessage);
            }
        });

        test('calculates percentage and fixed discounts without exceeding the order value', async () => {
            const request = createMockRequest();
            request.query
                .mockResolvedValueOnce({
                    recordset: [{
                        NgayBatDau: '2026-06-01',
                        NgayKetThuc: '2026-06-30',
                        SoLuong: 2,
                        DonHangToiThieu: 100,
                        LoaiGiamGia: 'Percentage',
                        GiaTri: 10
                    }]
                })
                .mockResolvedValueOnce({
                    recordset: [{
                        NgayBatDau: '2026-06-01',
                        NgayKetThuc: '2026-06-30',
                        SoLuong: 2,
                        DonHangToiThieu: 100,
                        LoaiGiamGia: 'Fixed',
                        GiaTri: 500
                    }]
                });
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(request) });

            const percentageResponse = createMockResponse();
            await order.checkCoupon({
                body: { code: 'sale', totalOrderValue: 200 }
            }, percentageResponse);
            expect(percentageResponse.json).toHaveBeenCalledWith(expect.objectContaining({
                discountAmount: 20,
                finalTotal: 180
            }));

            const fixedResponse = createMockResponse();
            await order.checkCoupon({
                body: { code: 'sale', totalOrderValue: 200 }
            }, fixedResponse);
            expect(fixedResponse.json).toHaveBeenCalledWith(expect.objectContaining({
                discountAmount: 200,
                finalTotal: 0
            }));
        });

        test('returns a server error if coupon lookup fails', async () => {
            const request = createMockRequest();
            request.query.mockRejectedValueOnce(new Error('database unavailable'));
            connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(request) });
            await order.checkCoupon({
                body: { code: 'sale', totalOrderValue: 200 }
            }, response);
            expect(response.status).toHaveBeenCalledWith(500);
        });
    });

    describe('createOrder', () => {
        function setRequests(requests) {
            configureSqlMocks(sql, requests, transaction);
        }

        function createRequestWithResult(result) {
            const request = createMockRequest();
            request.query.mockResolvedValueOnce(result);
            return request;
        }

        const validRequest = () => ({
            user: { id: 2 },
            body: {
                hoTen: 'Test',
                diaChi: 'Address',
                soDienThoai: '0123',
                phuongThucTT: 'COD',
                listItems: [4]
            }
        });

        test('rolls back when no product is selected or cart has no matching items', async () => {
            setRequests([]);
            await order.createOrder(validRequest(), response);
            expect(transaction.rollback).toHaveBeenCalledTimes(1);
            expect(response.status).toHaveBeenCalledWith(500);

            const cartRequest = createRequestWithResult({ recordset: [] });
            setRequests([cartRequest]);
            const emptyCartResponse = createMockResponse();
            await order.createOrder(validRequest(), emptyCartResponse);
            expect(emptyCartResponse.status).toHaveBeenCalledWith(500);
        });

        test('creates an order, reduces stock, stores details, and clears selected cart items', async () => {
            const cartRequest = createRequestWithResult({
                recordset: [{ MaBienThe: 4, SoLuong: 2, Gia: 100 }]
            });
            const orderRequest = createRequestWithResult({
                recordset: [{ MaDonHang: 81 }]
            });
            const stockRequest = createRequestWithResult({ rowsAffected: [1] });
            const detailRequest = createRequestWithResult({});
            const clearRequest = createRequestWithResult({});
            setRequests([cartRequest, orderRequest, stockRequest, detailRequest, clearRequest]);

            await order.createOrder(validRequest(), response);

            expect(transaction.commit).toHaveBeenCalledTimes(1);
            expect(response.setHeader).toHaveBeenCalled();
            expect(response.json).toHaveBeenCalledWith({
                message: 'Đặt hàng thành công!',
                orderId: 81
            });
        });

        test('applies a valid discount and decrements coupon inventory', async () => {
            jest.useFakeTimers().setSystemTime(new Date('2026-06-15T12:00:00Z'));
            const couponRequest = () => createRequestWithResult({
                recordset: [{
                    NgayBatDau: '2026-06-01',
                    NgayKetThuc: '2026-06-30',
                    SoLuong: 2,
                    DonHangToiThieu: 50,
                    LoaiGiamGia: 'Percentage',
                    GiaTri: 10
                }]
            });
            const cartRequest = createRequestWithResult({
                recordset: [{ MaBienThe: 4, SoLuong: 2, Gia: 100 }]
            });
            const decrementRequest = createRequestWithResult({});
            const orderRequest = createRequestWithResult({
                recordset: [{ MaDonHang: 82 }]
            });
            const stockRequest = createRequestWithResult({ rowsAffected: [1] });
            const detailRequest = createRequestWithResult({});
            const clearRequest = createRequestWithResult({});
            setRequests([
                cartRequest,
                couponRequest(),
                decrementRequest,
                orderRequest,
                stockRequest,
                detailRequest,
                clearRequest
            ]);

            const request = validRequest();
            request.body.maGiamGia = 'sale';
            await order.createOrder(request, response);

            expect(decrementRequest.query).toHaveBeenCalled();
            expect(orderRequest.input).toHaveBeenCalledWith('Total', sql.Decimal, 180);
            jest.useRealTimers();
        });

        test('rolls back if a selected variant is out of stock', async () => {
            const cartRequest = createRequestWithResult({
                recordset: [{ MaBienThe: 4, SoLuong: 2, Gia: 100 }]
            });
            const orderRequest = createRequestWithResult({
                recordset: [{ MaDonHang: 83 }]
            });
            const stockRequest = createRequestWithResult({ rowsAffected: [0] });
            setRequests([cartRequest, orderRequest, stockRequest]);

            await order.createOrder(validRequest(), response);

            expect(transaction.rollback).toHaveBeenCalledTimes(1);
            expect(response.status).toHaveBeenCalledWith(500);
            expect(response.json).toHaveBeenCalledWith({
                message: 'Sản phẩm (ID: 4) không đủ hàng!'
            });
        });
    });
});
