const bcrypt = require('bcryptjs');
const { connectDB, sql } = require('../config/dbConfig');
const {
    configureSqlMocks,
    createMockRequest,
    createMockResponse,
    createMockTransaction
} = require('./helpers/mockDb');
const user = require('../controllers/userController');

jest.mock('../config/dbConfig', () => ({
    connectDB: jest.fn(),
    sql: {
        Int: 'Int',
        NVarChar: 'NVarChar',
        VarChar: 'VarChar',
        Bit: 'Bit',
        Transaction: jest.fn(),
        Request: jest.fn()
    }
}));

describe('userController', () => {
    let response;
    let request;
    let transaction;
    let requests;
    let pool;
    let queryResults;

    beforeEach(() => {
        jest.restoreAllMocks();
        jest.clearAllMocks();
        response = createMockResponse();
        request = createMockRequest();
        queryResults = [];
        request.query.mockImplementation(() => Promise.resolve(queryResults.shift()));
        requests = [];
        transaction = createMockTransaction(request);
        pool = {
            request: jest.fn().mockReturnValue(request),
            transaction: jest.fn().mockReturnValue(transaction)
        };
        connectDB.mockResolvedValue(pool);
        sql.Transaction.mockImplementation(() => transaction);
        sql.Request.mockImplementation(() => requests.shift() || request);
        jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    test('getProfile returns user and address data; handles missing pool and SQL errors', async () => {
        queryResults.push(
            { recordset: [{ HoTen: 'Test' }] },
            { recordset: [{ MaDiaChi: 1 }] }
        );
        await user.getProfile({ user: { id: 1 } }, response);
        expect(response.json).toHaveBeenCalledWith({
            user: { HoTen: 'Test' },
            addresses: [{ MaDiaChi: 1 }]
        });

        connectDB.mockResolvedValueOnce(null);
        const missingPoolResponse = createMockResponse();
        await user.getProfile({ user: { id: 1 } }, missingPoolResponse);
        expect(missingPoolResponse.status).toHaveBeenCalledWith(500);

        request.query.mockRejectedValueOnce(new Error('read failed'));
        const errorResponse = createMockResponse();
        await user.getProfile({ user: { id: 1 } }, errorResponse);
        expect(errorResponse.status).toHaveBeenCalledWith(500);
    });

    test('addAddress sets the first address or the requested default and commits', async () => {
        const countRequest = createMockRequest();
        const insertRequest = createMockRequest();
        requests.push(createMockRequest(), countRequest, insertRequest);
        countRequest.query.mockResolvedValueOnce({ recordset: [{ count: 0 }] });
        insertRequest.query.mockResolvedValueOnce({});

        await user.addAddress({
            user: { id: 4 },
            body: { hoTen: 'Test', sdt: '123', diaChi: 'Address', macDinh: false }
        }, response);
        expect(insertRequest.input).toHaveBeenCalledWith('IsDefault', sql.Bit, 1);
        expect(transaction.commit).toHaveBeenCalledTimes(1);
        expect(response.setHeader).toHaveBeenCalledWith(
            'Content-Type',
            'application/json; charset=utf-8'
        );

        const defaultUpdateRequest = createMockRequest();
        const existingCountRequest = createMockRequest();
        const secondInsertRequest = createMockRequest();
        requests.push(defaultUpdateRequest, existingCountRequest, secondInsertRequest);
        defaultUpdateRequest.query.mockResolvedValueOnce({});
        existingCountRequest.query.mockResolvedValueOnce({ recordset: [{ count: 1 }] });
        secondInsertRequest.query.mockResolvedValueOnce({});
        await user.addAddress({
            user: { id: 4 },
            body: { hoTen: 'Test', sdt: '123', diaChi: 'Address 2', macDinh: true }
        }, createMockResponse());
        expect(secondInsertRequest.input).toHaveBeenCalledWith('IsDefault', sql.Bit, 1);
    });

    test('addAddress rolls back and reports database errors', async () => {
        const countRequest = createMockRequest();
        countRequest.query.mockRejectedValueOnce(new Error('insert failed'));
        requests.push(createMockRequest(), countRequest);
        await user.addAddress({ user: { id: 1 }, body: {} }, response);
        expect(transaction.rollback).toHaveBeenCalledTimes(1);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('setDefaultAddress commits the two address updates and rolls back on failure', async () => {
        const clearRequest = createMockRequest();
        const setRequest = createMockRequest();
        requests.push(clearRequest, setRequest);
        clearRequest.query.mockResolvedValueOnce({});
        setRequest.query.mockResolvedValueOnce({});
        await user.setDefaultAddress({
            user: { id: 3 },
            params: { addressId: 7 }
        }, response);
        expect(transaction.commit).toHaveBeenCalledTimes(1);
        expect(response.json).toHaveBeenCalledWith({ message: 'Đã đặt làm mặc định' });

        const failingRequest = createMockRequest();
        failingRequest.query.mockRejectedValueOnce(new Error('update failed'));
        requests.push(failingRequest);
        const errorResponse = createMockResponse();
        await user.setDefaultAddress({
            user: { id: 3 },
            params: { addressId: 7 }
        }, errorResponse);
        expect(transaction.rollback).toHaveBeenCalledTimes(1);
        expect(errorResponse.status).toHaveBeenCalledWith(500);
    });

    test('deleteAddress blocks default addresses, deletes regular addresses, and handles errors', async () => {
        queryResults.push({ recordset: [{ LaMacDinh: true }] });
        await user.deleteAddress({
            user: { id: 1 },
            params: { addressId: 4 }
        }, response);
        expect(response.status).toHaveBeenCalledWith(400);

        queryResults.push({ recordset: [{ LaMacDinh: false }] }, {});
        await user.deleteAddress({
            user: { id: 1 },
            params: { addressId: 5 }
        }, response);
        expect(response.json).toHaveBeenCalledWith({ message: 'Đã xóa địa chỉ' });

        request.query.mockRejectedValueOnce(new Error('delete failed'));
        const errorResponse = createMockResponse();
        await user.deleteAddress({
            user: { id: 1 },
            params: { addressId: 5 }
        }, errorResponse);
        expect(errorResponse.status).toHaveBeenCalledWith(500);
    });

    test('getOrderHistory groups line items by order and returns an empty list', async () => {
        queryResults.push({
            recordset: [
                { MaDonHang: 1, TenSP: 'Áo', SoLuong: 2 },
                { MaDonHang: 1, TenSP: 'Quần', SoLuong: 1 },
                { MaDonHang: 2, TenSP: 'Giày', SoLuong: 1 }
            ]
        });
        await user.getOrderHistory({ user: { id: 1 } }, response);
        const orders = response.json.mock.calls[0][0];
        expect(orders).toHaveLength(2);
        expect(orders[0].Items).toHaveLength(2);

        queryResults.push({ recordset: [] });
        const emptyResponse = createMockResponse();
        await user.getOrderHistory({ user: { id: 1 } }, emptyResponse);
        expect(emptyResponse.json).toHaveBeenCalledWith([]);
    });

    test('getOrderHistory returns 500 on a query failure', async () => {
        request.query.mockRejectedValueOnce(new Error('read failed'));
        await user.getOrderHistory({ user: { id: 1 } }, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('updateProfile validates fields, updates valid data, and handles errors', async () => {
        await user.updateProfile({ user: { id: 1 }, body: { hoTen: '' } }, response);
        expect(response.status).toHaveBeenCalledWith(400);

        queryResults.push({});
        await user.updateProfile({
            user: { id: 1 },
            body: { hoTen: 'Test', soDienThoai: '0123' }
        }, response);
        expect(response.json).toHaveBeenCalledWith({
            message: 'Cập nhật thông tin thành công!'
        });

        request.query.mockRejectedValueOnce(new Error('update failed'));
        const errorResponse = createMockResponse();
        await user.updateProfile({
            user: { id: 1 },
            body: { hoTen: 'Test', soDienThoai: '0123' }
        }, errorResponse);
        expect(errorResponse.status).toHaveBeenCalledWith(500);
    });

    test('cancelOrder rejects unknown orders and orders in non-cancellable states', async () => {
        const checkRequest = createMockRequest();
        checkRequest.query.mockResolvedValueOnce({ recordset: [] });
        configureSqlMocks(sql, [checkRequest], transaction);
        await user.cancelOrder({
            user: { id: 1 },
            params: { id: 5 }
        }, response);
        expect(transaction.rollback).toHaveBeenCalledTimes(1);
        expect(response.status).toHaveBeenCalledWith(500);

        const statusRequest = createMockRequest();
        statusRequest.query.mockResolvedValueOnce({
            recordset: [{ TrangThai: 'Đang giao' }]
        });
        configureSqlMocks(sql, [statusRequest], transaction);
        const statusResponse = createMockResponse();
        await user.cancelOrder({
            user: { id: 1 },
            params: { id: 5 }
        }, statusResponse);
        expect(statusResponse.json).toHaveBeenCalledWith({
            message: 'Chỉ có thể hủy đơn hàng đang chờ xác nhận!'
        });
    });

    test('cancelOrder restores stock and commits; rolls back database errors', async () => {
        const checkRequest = createMockRequest();
        const updateRequest = createMockRequest();
        const detailRequest = createMockRequest();
        const stockRequest = createMockRequest();
        checkRequest.query.mockResolvedValueOnce({
            recordset: [{ TrangThai: 'Chờ xác nhận' }]
        });
        updateRequest.query.mockResolvedValueOnce({});
        detailRequest.query.mockResolvedValueOnce({
            recordset: [{ MaBienThe: 9, SoLuong: 2 }]
        });
        stockRequest.query.mockResolvedValueOnce({});
        configureSqlMocks(sql, [checkRequest, updateRequest, detailRequest, stockRequest], transaction);
        await user.cancelOrder({
            user: { id: 1 },
            params: { id: 5 }
        }, response);
        expect(transaction.commit).toHaveBeenCalledTimes(1);
        expect(response.json).toHaveBeenCalledWith({
            message: 'Hủy đơn hàng thành công!'
        });

        const failedCheck = createMockRequest();
        failedCheck.query.mockRejectedValueOnce(new Error('database failed'));
        configureSqlMocks(sql, [failedCheck], transaction);
        const errorResponse = createMockResponse();
        await user.cancelOrder({
            user: { id: 1 },
            params: { id: 5 }
        }, errorResponse);
        expect(transaction.rollback).toHaveBeenCalledTimes(1);
        expect(errorResponse.status).toHaveBeenCalledWith(500);
    });

    test('changePassword validates credentials and changes a valid password', async () => {
        await user.changePassword({ user: { id: 1 }, body: {} }, response);
        expect(response.status).toHaveBeenCalledWith(400);

        const shortResponse = createMockResponse();
        await user.changePassword({
            user: { id: 1 },
            body: { currentPassword: 'old', newPassword: 'short' }
        }, shortResponse);
        expect(shortResponse.status).toHaveBeenCalledWith(400);

        const weakResponse = createMockResponse();
        await user.changePassword({
            user: { id: 1 },
            body: { currentPassword: 'old', newPassword: 'weakpass1' }
        }, weakResponse);
        expect(weakResponse.status).toHaveBeenCalledWith(400);

        queryResults.push({ recordset: [] });
        const missingUserResponse = createMockResponse();
        await user.changePassword({
            user: { id: 1 },
            body: { currentPassword: 'old', newPassword: 'Strong!123' }
        }, missingUserResponse);
        expect(missingUserResponse.status).toHaveBeenCalledWith(404);

        queryResults.push({ recordset: [{ MatKhau: 'old-hash' }] });
        jest.spyOn(bcrypt, 'compare').mockResolvedValueOnce(false);
        const wrongPasswordResponse = createMockResponse();
        await user.changePassword({
            user: { id: 1 },
            body: { currentPassword: 'wrong', newPassword: 'Strong!123' }
        }, wrongPasswordResponse);
        expect(wrongPasswordResponse.status).toHaveBeenCalledWith(401);

        queryResults.push({ recordset: [{ MatKhau: 'old-hash' }] }, {});
        jest.spyOn(bcrypt, 'compare').mockResolvedValueOnce(true);
        jest.spyOn(bcrypt, 'hash').mockResolvedValueOnce('new-hash');
        const successResponse = createMockResponse();
        await user.changePassword({
            user: { id: 1 },
            body: { currentPassword: 'old', newPassword: 'Strong!123' }
        }, successResponse);
        expect(successResponse.json).toHaveBeenCalledWith({
            success: true,
            message: 'Đổi mật khẩu thành công!'
        });
    });

    test('changePassword reports database and hashing errors', async () => {
        request.query.mockRejectedValueOnce(new Error('read failed'));
        await user.changePassword({
            user: { id: 1 },
            body: { currentPassword: 'old', newPassword: 'Strong!123' }
        }, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });
});
