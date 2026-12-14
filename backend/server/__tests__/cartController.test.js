const { connectDB, sql } = require('../config/dbConfig');
const { createMockRequest, createMockResponse } = require('./helpers/mockDb');
const cart = require('../controllers/cartController');

jest.mock('../config/dbConfig', () => ({
    connectDB: jest.fn(),
    sql: { Int: 'Int' }
}));

describe('cartController', () => {
    let request;
    let response;
    let results;
    let pool;

    beforeEach(() => {
        jest.clearAllMocks();
        request = createMockRequest();
        results = [];
        request.query.mockImplementation(() => Promise.resolve(results.shift()));
        pool = { request: jest.fn().mockReturnValue(request) };
        connectDB.mockResolvedValue(pool);
        response = createMockResponse();
    });

    test('getCart returns items or an empty list when no cart exists', async () => {
        results.push({ recordset: [{ MaGioHang: 5 }] }, { recordset: [{ MaBienThe: 2 }] });
        await cart.getCart({ user: { id: 1 } }, response);
        expect(response.json).toHaveBeenCalledWith([{ MaBienThe: 2 }]);

        request.query.mockClear();
        results.push({ recordset: [] });
        const emptyResponse = createMockResponse();
        await cart.getCart({ user: { id: 1 } }, emptyResponse);
        expect(emptyResponse.json).toHaveBeenCalledWith([]);
    });

    test('getCart handles a missing pool and SQL errors', async () => {
        connectDB.mockResolvedValueOnce(null);
        await cart.getCart({ user: { id: 1 } }, response);
        expect(response.status).toHaveBeenCalledWith(500);

        request.query.mockRejectedValueOnce(new Error('read failed'));
        await cart.getCart({ user: { id: 1 } }, response);
        expect(response.status).toHaveBeenLastCalledWith(500);
    });

    test.each([
        [{ recordset: [{ MaChiTietGH: 1 }] }, 'UPDATE ChiTietGioHang'],
        [{ recordset: [] }, 'INSERT INTO ChiTietGioHang']
    ])('addToCart updates existing rows or inserts a new row', async (existing, expectedQuery) => {
        results.push({ recordset: [{ MaGioHang: 5 }] }, existing, {});
        await cart.addToCart({
            user: { id: 1 },
            body: { maBienThe: 7, soLuong: 2 }
        }, response);
        expect(request.query.mock.calls[2][0]).toContain(expectedQuery);
        expect(response.json).toHaveBeenCalledWith({ message: 'Đã thêm vào giỏ' });
    });

    test('addToCart handles an unavailable pool and query failures', async () => {
        connectDB.mockResolvedValueOnce(null);
        await cart.addToCart({ user: { id: 1 }, body: {} }, response);
        expect(response.status).toHaveBeenCalledWith(500);

        request.query.mockRejectedValueOnce(new Error('query failed'));
        await cart.addToCart({ user: { id: 1 }, body: {} }, response);
        expect(response.status).toHaveBeenLastCalledWith(500);
    });

    test('updateCartItem updates a row and handles failures', async () => {
        results.push({});
        await cart.updateCartItem({ body: { maChiTietGH: 2, soLuong: 4 } }, response);
        expect(request.input).toHaveBeenCalledWith('Sl', sql.Int, 4);
        expect(response.json).toHaveBeenCalledWith({ message: 'Đã cập nhật' });

        connectDB.mockResolvedValueOnce(null);
        await cart.updateCartItem({ body: {} }, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('removeCartItem removes an item and handles SQL errors', async () => {
        results.push({});
        await cart.removeCartItem({ params: { id: 2 } }, response);
        expect(response.json).toHaveBeenCalledWith({ message: 'Đã xóa sản phẩm' });

        request.query.mockRejectedValueOnce(new Error('delete failed'));
        await cart.removeCartItem({ params: { id: 2 } }, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('mergeCart skips empty data, merges existing rows, and inserts new ones', async () => {
        await cart.mergeCart({ body: { items: [] } }, response);
        expect(connectDB).not.toHaveBeenCalled();
        expect(response.json).toHaveBeenCalledWith({ message: 'No items' });

        results.push(
            { recordset: [{ MaGioHang: 5 }] },
            { recordset: [{ MaBienThe: 1 }] },
            {},
            { recordset: [] },
            {}
        );
        await cart.mergeCart({
            user: { id: 1 },
            body: { items: [{ maBienThe: 1, soLuong: 2 }, { maBienThe: 2, soLuong: 1 }] }
        }, response);
        expect(request.query.mock.calls[2][0]).toContain('UPDATE ChiTietGioHang');
        expect(request.query.mock.calls[4][0]).toContain('INSERT INTO ChiTietGioHang');
        expect(response.json).toHaveBeenLastCalledWith({ message: 'Merge thành công' });
    });

    test('mergeCart handles an unavailable pool and SQL errors', async () => {
        connectDB.mockResolvedValueOnce(null);
        await cart.mergeCart({ user: { id: 1 }, body: { items: [{ maBienThe: 1 }] } }, response);
        expect(response.status).toHaveBeenCalledWith(500);

        request.query.mockRejectedValueOnce(new Error('query failed'));
        await cart.mergeCart({ user: { id: 1 }, body: { items: [{ maBienThe: 1 }] } }, response);
        expect(response.status).toHaveBeenLastCalledWith(500);
    });
});
