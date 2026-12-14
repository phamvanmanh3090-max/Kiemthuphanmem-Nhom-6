const { connectDB, sql } = require('../config/dbConfig');
const {
    createMockRequest,
    createMockResponse,
    createMockTransaction
} = require('./helpers/mockDb');
const products = require('../controllers/productController');

jest.mock('../config/dbConfig', () => ({
    connectDB: jest.fn(),
    sql: {
        Int: 'Int',
        NVarChar: 'NVarChar',
        VarChar: 'VarChar',
        Decimal: jest.fn(() => 'Decimal'),
        Transaction: jest.fn(),
        Request: jest.fn()
    }
}));

describe('productController', () => {
    let response;
    let request;
    let transaction;
    let pool;
    let queryResults;

    beforeEach(() => {
        jest.restoreAllMocks();
        jest.clearAllMocks();
        response = createMockResponse();
        request = createMockRequest();
        queryResults = [];
        request.query.mockImplementation(() => Promise.resolve(queryResults.shift()));
        transaction = createMockTransaction(request);
        pool = {
            request: jest.fn().mockReturnValue(request),
            transaction: jest.fn().mockReturnValue(transaction)
        };
        connectDB.mockResolvedValue(pool);
        sql.Request.mockImplementation(() => request);
        sql.Transaction.mockImplementation(() => transaction);
        jest.spyOn(console, 'log').mockImplementation(() => {});
        jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    test('getProducts applies filters and ordering; default ordering is covered too', async () => {
        queryResults.push({ recordset: [{ MaSP: 1 }] });
        await products.getProducts({
            query: {
                category: '3',
                keyword: 'áo',
                minPrice: '100',
                maxPrice: '500',
                sort: 'price_asc'
            }
        }, response);
        expect(request.input).toHaveBeenCalledTimes(4);
        expect(request.query.mock.calls[0][0]).toContain('ORDER BY bt_dai_dien.Gia ASC');
        expect(response.json).toHaveBeenCalledWith([{ MaSP: 1 }]);

        request.query.mockClear();
        queryResults.push({ recordset: [] });
        await products.getProducts({ query: {} }, response);
        expect(request.query.mock.calls[0][0]).toContain('ORDER BY sp.NgayTao DESC');
    });

    test.each([
        ['price_desc', 'ORDER BY bt_dai_dien.Gia DESC'],
        ['oldest', 'ORDER BY sp.NgayTao ASC']
    ])('getProducts sorts by %s', async (sort, orderBy) => {
        queryResults.push({ recordset: [] });
        await products.getProducts({ query: { sort } }, response);
        expect(request.query.mock.calls[0][0]).toContain(orderBy);
    });

    test('getProducts returns a server error when the query fails', async () => {
        request.query.mockRejectedValueOnce(new Error('query failed'));
        await products.getProducts({ query: {} }, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('getProductDetail maps the product and variants', async () => {
        queryResults.push(
            { recordset: [{ MaSP: 1, TenSP: 'Áo', MoTa: 'Mô tả', TenDanhMuc: 'Nam' }] },
            { recordset: [{ variantId: 2, price: 100 }] }
        );
        await products.getProductDetail({ params: { id: 1 } }, response);
        expect(response.json).toHaveBeenCalledWith({
            id: 1,
            name: 'Áo',
            desc: 'Mô tả',
            category: 'Nam',
            variants: [{ variantId: 2, price: 100 }]
        });
    });

    test('getProductDetail returns 404 when no product exists', async () => {
        queryResults.push({ recordset: [] });
        await products.getProductDetail({ params: { id: 404 } }, response);
        expect(response.status).toHaveBeenCalledWith(404);
    });

    test('getProductDetail reports database errors', async () => {
        request.query.mockRejectedValueOnce(new Error('read failed'));
        await products.getProductDetail({ params: { id: 1 } }, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('getMasterData returns all lookup lists', async () => {
        queryResults.push(
            { recordset: ['category'] },
            { recordset: ['color'] },
            { recordset: ['size'] }
        );
        await products.getMasterData({}, response);
        expect(response.json).toHaveBeenCalledWith({
            categories: ['category'],
            colors: ['color'],
            sizes: ['size']
        });
    });

    test('getMasterData reports query errors', async () => {
        request.query.mockRejectedValueOnce(new Error('read failed'));
        await products.getMasterData({}, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('getVariantsByIds skips empty input and loads requested variants', async () => {
        await products.getVariantsByIds({ body: { ids: [] } }, response);
        expect(connectDB).not.toHaveBeenCalled();
        expect(response.json).toHaveBeenCalledWith([]);

        queryResults.push({ recordset: [{ MaBienThe: 1 }] });
        await products.getVariantsByIds({ body: { ids: [1, 2] } }, response);
        expect(request.input).toHaveBeenCalledWith('id0', sql.Int, 1);
        expect(request.input).toHaveBeenCalledWith('id1', sql.Int, 2);
        expect(request.query.mock.calls[0][0]).toContain('IN (@id0,@id1)');
    });

    test('getVariantsByIds reports database errors', async () => {
        request.query.mockRejectedValueOnce(new Error('read failed'));
        await products.getVariantsByIds({ body: { ids: [1] } }, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('getCategories returns categories and handles failures', async () => {
        queryResults.push({ recordset: [{ id: 1 }] });
        await products.getCategories({}, response);
        expect(response.json).toHaveBeenCalledWith([{ id: 1 }]);

        request.query.mockRejectedValueOnce(new Error('read failed'));
        await products.getCategories({}, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('createProductAdmin validates required data and duplicate variants', async () => {
        await products.createProductAdmin({ body: {} }, response);
        expect(response.status).toHaveBeenCalledWith(400);

        await products.createProductAdmin({
            body: {
                tenSP: 'Áo',
                maDanhMuc: 1,
                bienThe: [
                    { maMauSac: 1, maKichCo: 2 },
                    { maMauSac: 1, maKichCo: 2 }
                ]
            }
        }, response);
        expect(response.status).toHaveBeenLastCalledWith(400);
        expect(connectDB).not.toHaveBeenCalled();
    });

    test('createProductAdmin creates a product with and without variants', async () => {
        queryResults.push({ recordset: [{ MaSP: 51 }] });
        await products.createProductAdmin({
            body: { tenSP: 'Áo', maDanhMuc: 1 }
        }, response);
        expect(transaction.commit).toHaveBeenCalledTimes(1);
        expect(response.status).toHaveBeenCalledWith(201);

        transaction.commit.mockClear();
        queryResults.push(
            { recordset: [{ MaSP: 52 }] },
            {},
            {}
        );
        await products.createProductAdmin({
            body: {
                tenSP: 'Quần',
                maDanhMuc: 1,
                bienThe: [
                    { maMauSac: 1, maKichCo: 2, gia: 100, soLuongTon: 1 },
                    { maMauSac: 2, maKichCo: 3, gia: 200, soLuongTon: 2 }
                ]
            }
        }, response);
        expect(transaction.commit).toHaveBeenCalledTimes(1);
    });

    test('createProductAdmin rolls back when insert fails', async () => {
        request.query.mockRejectedValueOnce(new Error('insert failed'));
        await products.createProductAdmin({
            body: { tenSP: 'Áo', maDanhMuc: 1 }
        }, response);
        expect(transaction.rollback).toHaveBeenCalledTimes(1);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('getAllProductsAdmin returns products and handles errors', async () => {
        queryResults.push({ recordset: [{ MaSP: 1 }] });
        await products.getAllProductsAdmin({}, response);
        expect(response.json).toHaveBeenCalledWith({ products: [{ MaSP: 1 }] });

        request.query.mockRejectedValueOnce(new Error('read failed'));
        await products.getAllProductsAdmin({}, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('getProductDetailAdmin handles missing and found products', async () => {
        queryResults.push({ recordset: [] });
        await products.getProductDetailAdmin({ params: { id: 404 } }, response);
        expect(response.status).toHaveBeenCalledWith(404);

        queryResults.push(
            { recordset: [{ MaSP: 1 }] },
            { recordset: [{ MaBienThe: 2 }] }
        );
        await products.getProductDetailAdmin({ params: { id: 1 } }, response);
        expect(response.json).toHaveBeenCalledWith({
            product: { MaSP: 1 },
            variants: [{ MaBienThe: 2 }]
        });
    });

    test('getProductDetailAdmin reports database errors', async () => {
        request.query.mockRejectedValueOnce(new Error('read failed'));
        await products.getProductDetailAdmin({ params: { id: 1 } }, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('updateProductAdmin detects duplicates and updates/inserts variants', async () => {
        await products.updateProductAdmin({
            params: { id: 1 },
            body: {
                bienThe: [
                    { maMauSac: 1, maKichCo: 1 },
                    { maMauSac: 1, maKichCo: 1 }
                ]
            }
        }, response);
        expect(response.status).toHaveBeenCalledWith(400);
        expect(connectDB).not.toHaveBeenCalled();

        queryResults.push({}, {}, {});
        await products.updateProductAdmin({
            params: { id: 1 },
            body: {
                tenSP: 'Áo',
                maDanhMuc: 1,
                bienThe: [
                    { maBienThe: 7, maMauSac: 1, maKichCo: 1, gia: 100, soLuongTon: 3 },
                    { maMauSac: 2, maKichCo: 2, gia: 200, soLuongTon: 4 }
                ]
            }
        }, response);
        expect(transaction.commit).toHaveBeenCalledTimes(1);
        expect(request.query).toHaveBeenCalledTimes(3);
    });

    test('updateProductAdmin rolls back on SQL failure', async () => {
        request.query.mockRejectedValueOnce(new Error('update failed'));
        await products.updateProductAdmin({ params: { id: 1 }, body: {} }, response);
        expect(transaction.rollback).toHaveBeenCalledTimes(1);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('deleteProductAdmin updates status and handles errors', async () => {
        queryResults.push({});
        await products.deleteProductAdmin({ params: { id: 1 } }, response);
        expect(response.json).toHaveBeenCalledWith({
            success: true,
            message: 'Xóa sản phẩm thành công!'
        });

        request.query.mockRejectedValueOnce(new Error('delete failed'));
        await products.deleteProductAdmin({ params: { id: 1 } }, response);
        expect(response.status).toHaveBeenCalledWith(500);
    });

    test('hardDeleteProductAdmin commits or rolls back both delete statements', async () => {
        queryResults.push({}, {});
        await products.hardDeleteProductAdmin({ params: { id: 1 } }, response);
        expect(transaction.commit).toHaveBeenCalledTimes(1);

        transaction.rollback.mockClear();
        request.query.mockRejectedValueOnce(new Error('constraint failed'));
        await products.hardDeleteProductAdmin({ params: { id: 1 } }, response);
        expect(transaction.rollback).toHaveBeenCalledTimes(1);
        expect(response.status).toHaveBeenCalledWith(500);
    });
});
