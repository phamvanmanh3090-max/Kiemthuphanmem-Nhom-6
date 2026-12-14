const couponController = require('../controllers/admin/couponController');
const { connectDB } = require('../config/dbConfig');

jest.mock('../config/dbConfig', () => ({
    connectDB: jest.fn(),
    sql: {
        VarChar: 'VarChar',
        NVarChar: 'NVarChar',
        Decimal: jest.fn(),
        DateTime: 'DateTime',
        Int: 'Int'
    }
}));

describe('couponController', () => {
    let req;
    let res;
    let mockRequest;

    beforeEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
        jest.clearAllMocks();
        req = { body: {} };
        res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn()
        };
        mockRequest = {
            input: jest.fn().mockReturnThis(),
            query: jest.fn()
        };
        connectDB.mockResolvedValue({
            request: jest.fn().mockReturnValue(mockRequest)
        });
    });

    test('returns 400 when required fields are missing', async () => {
        req.body = { Code: 'SALE10' };

        await couponController.createCoupon(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Vui lòng điền đầy đủ thông tin!'
        });
    });

    test('returns 400 when the discount value is not positive', async () => {
        req.body = {
            Code: 'SALE0',
            LoaiGiamGia: 'Fixed',
            GiaTri: -5000,
            NgayBatDau: '2026-05-01',
            NgayKetThuc: '2026-05-10',
            SoLuong: 10
        };

        await couponController.createCoupon(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Giá trị giảm phải lớn hơn 0!'
        });
    });

    test('returns 400 when the end date is not after the start date', async () => {
        req.body = {
            Code: 'SALE20',
            LoaiGiamGia: 'Fixed',
            GiaTri: 20000,
            NgayBatDau: '2026-05-10',
            NgayKetThuc: '2026-05-01',
            SoLuong: 10
        };

        await couponController.createCoupon(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Ngày kết thúc phải sau ngày bắt đầu!'
        });
    });

    test('returns 400 when a percentage discount exceeds 100', async () => {
        req.body = {
            Code: 'SALE150',
            LoaiGiamGia: 'Percentage',
            GiaTri: 150,
            NgayBatDau: '2026-05-01',
            NgayKetThuc: '2026-05-10',
            SoLuong: 10
        };

        await couponController.createCoupon(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Giá trị giảm theo % không được vượt quá 100!'
        });
    });

    test('returns 400 when the code already exists', async () => {
        req.body = {
            Code: 'he2026',
            LoaiGiamGia: 'Percentage',
            GiaTri: 15,
            NgayBatDau: '2026-05-01',
            NgayKetThuc: '2026-05-10',
            SoLuong: 10
        };
        mockRequest.query.mockResolvedValueOnce({
            recordset: [{ MaCoupon: 1, Code: 'HE2026' }]
        });

        await couponController.createCoupon(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Mã Code đã tồn tại!'
        });
    });

    test('returns 201 when the coupon is created successfully', async () => {
        req.body = {
            Code: 'he2026',
            MoTa: 'Khuyến mãi hè',
            LoaiGiamGia: 'Percentage',
            GiaTri: 15,
            DonHangToiThieu: 200000,
            NgayBatDau: '2026-05-01',
            NgayKetThuc: '2026-05-10',
            SoLuong: 50
        };
        mockRequest.query
            .mockResolvedValueOnce({ recordset: [] })
            .mockResolvedValueOnce({ rowsAffected: [1] });

        await couponController.createCoupon(req, res);

        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            message: 'Tạo mã giảm giá thành công!'
        });
    });

    test('returns 500 when the database operation fails', async () => {
        req.body = {
            Code: 'ERR2026',
            LoaiGiamGia: 'Fixed',
            GiaTri: 50000,
            NgayBatDau: '2026-05-01',
            NgayKetThuc: '2026-05-10',
            SoLuong: 10
        };
        connectDB.mockRejectedValueOnce(new Error('SQL Server Connection Timeout'));

        await couponController.createCoupon(req, res);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'SQL Server Connection Timeout'
        });
    });

        test('getAllCoupons maps upcoming, active, and expired statuses', async () => {
            jest.useFakeTimers().setSystemTime(new Date('2026-06-15T12:00:00Z'));
            mockRequest.query.mockResolvedValueOnce({
                recordset: [
                    { Code: 'FUTURE', NgayBatDau: '2026-06-16', NgayKetThuc: '2026-06-20', SoLuong: 1 },
                    { Code: 'ACTIVE', NgayBatDau: '2026-06-01', NgayKetThuc: '2026-06-20', SoLuong: 1 },
                    { Code: 'EXPIRED', NgayBatDau: '2026-06-01', NgayKetThuc: '2026-06-14', SoLuong: 1 },
                    { Code: 'EMPTY', NgayBatDau: '2026-06-01', NgayKetThuc: '2026-06-20', SoLuong: 0 }
                ]
            });

            await couponController.getAllCoupons({}, res);

            expect(res.json.mock.calls[0][0].data.map(coupon => coupon.TrangThai)).toEqual([
                'Chưa diễn ra',
                'Hoạt động',
                'Hết hạn',
                'Hết hạn'
            ]);
            jest.useRealTimers();
        });

        test('getAllCoupons returns a server error on query failure', async () => {
            mockRequest.query.mockRejectedValueOnce(new Error('query failed'));
            const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

            await couponController.getAllCoupons({}, res);

            expect(res.status).toHaveBeenCalledWith(500);
            consoleSpy.mockRestore();
        });

        test('updateCoupon validates required data and date order', async () => {
            await couponController.updateCoupon({ params: { id: 1 }, body: {} }, res);
            expect(res.status).toHaveBeenCalledWith(400);

            await couponController.updateCoupon({
                params: { id: 1 },
                body: {
                    NgayBatDau: '2026-06-10',
                    NgayKetThuc: '2026-06-01',
                    SoLuong: 1
                }
            }, res);
            expect(res.status).toHaveBeenLastCalledWith(400);
            expect(mockRequest.query).not.toHaveBeenCalled();
        });

        test('updateCoupon reports missing rows, success, and SQL errors', async () => {
            mockRequest.query.mockResolvedValueOnce({ rowsAffected: [0] });
            await couponController.updateCoupon({
                params: { id: 1 },
                body: {
                    NgayBatDau: '2026-06-01',
                    NgayKetThuc: '2026-06-10',
                    SoLuong: 1
                }
            }, res);
            expect(res.status).toHaveBeenCalledWith(404);

            mockRequest.query.mockResolvedValueOnce({ rowsAffected: [1] });
            await couponController.updateCoupon({
                params: { id: 1 },
                body: {
                    NgayBatDau: '2026-06-01',
                    NgayKetThuc: '2026-06-10',
                    SoLuong: 1
                }
            }, res);
            expect(res.json).toHaveBeenCalledWith({
                success: true,
                message: 'Cập nhật mã giảm giá thành công!'
            });

            mockRequest.query.mockRejectedValueOnce(new Error('update failed'));
            const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
            await couponController.updateCoupon({
                params: { id: 1 },
                body: {
                    NgayBatDau: '2026-06-01',
                    NgayKetThuc: '2026-06-10',
                    SoLuong: 1
                }
            }, res);
            expect(res.status).toHaveBeenLastCalledWith(500);
            consoleSpy.mockRestore();
        });

        test('deleteCoupon reports missing rows, success, and SQL errors', async () => {
            mockRequest.query.mockResolvedValueOnce({ rowsAffected: [0] });
            await couponController.deleteCoupon({ params: { id: 1 } }, res);
            expect(res.status).toHaveBeenCalledWith(404);

            mockRequest.query.mockResolvedValueOnce({ rowsAffected: [1] });
            await couponController.deleteCoupon({ params: { id: 1 } }, res);
            expect(res.json).toHaveBeenCalledWith({
                success: true,
                message: 'Xóa mã giảm giá thành công!'
            });

            mockRequest.query.mockRejectedValueOnce(new Error('delete failed'));
            const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
            await couponController.deleteCoupon({ params: { id: 1 } }, res);
            expect(res.status).toHaveBeenLastCalledWith(500);
            consoleSpy.mockRestore();
    });
});
