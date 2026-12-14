const { connectDB, sql } = require('../../config/dbConfig');
const { createMockRequest, createMockResponse } = require('../helpers/mockDb');
const adminOrders = require('../../controllers/admin/orderController');

jest.mock('../../config/dbConfig', () => ({
    connectDB: jest.fn(),
    sql: { Int: 'Int', NVarChar: 'NVarChar' }
}));

describe('admin order controller', () => {
    let request;
    let response;

    beforeEach(() => {
        jest.restoreAllMocks();
        jest.clearAllMocks();
        request = createMockRequest();
        response = createMockResponse();
        connectDB.mockResolvedValue({ request: jest.fn().mockReturnValue(request) });
        jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    test('getOrders returns results with the UTF-8 header and handles errors', async () => {
        request.query.mockResolvedValueOnce({ recordset: [{ MaDonHang: 1 }] });
        await adminOrders.getOrders({}, response);
        expect(response.setHeader).toHaveBeenCalledWith(
            'Content-Type',
            'application/json; charset=utf-8'
        );
        expect(response.json).toHaveBeenCalledWith([{ MaDonHang: 1 }]);

        request.query.mockRejectedValueOnce(new Error('read failed'));
        const errorResponse = createMockResponse();
        await adminOrders.getOrders({}, errorResponse);
        expect(errorResponse.status).toHaveBeenCalledWith(500);
    });

    test('updateOrderStatus validates status, handles no rows, success, and query failure', async () => {
        await adminOrders.updateOrderStatus({ params: { id: 1 }, body: {} }, response);
        expect(response.status).toHaveBeenCalledWith(400);

        request.query.mockResolvedValueOnce({ recordset: [{ AffectedRows: 0 }] });
        const missingResponse = createMockResponse();
        await adminOrders.updateOrderStatus({
            params: { id: 1 },
            body: { TrangThai: 'Đang giao' }
        }, missingResponse);
        expect(missingResponse.status).toHaveBeenCalledWith(404);

        request.query.mockResolvedValueOnce({ recordset: [{ AffectedRows: 1 }] });
        const successResponse = createMockResponse();
        await adminOrders.updateOrderStatus({
            params: { id: 1 },
            body: { TrangThai: 'Đang giao' }
        }, successResponse);
        expect(successResponse.json).toHaveBeenCalledWith({
            message: 'Cập nhật trạng thái đơn hàng thành công'
        });

        request.query.mockRejectedValueOnce(new Error('update failed'));
        const errorResponse = createMockResponse();
        await adminOrders.updateOrderStatus({
            params: { id: 1 },
            body: { TrangThai: 'Đang giao' }
        }, errorResponse);
        expect(errorResponse.status).toHaveBeenCalledWith(500);
    });
});
