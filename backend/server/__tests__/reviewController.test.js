const { addReview, getReviewsByProduct } = require('../controllers/reviewController');
const { connectDB } = require('../config/dbConfig');

jest.mock('../config/dbConfig', () => ({
    connectDB: jest.fn(),
    sql: {
        Int: 'Int',
        NText: 'NText'
    }
}));

describe('addReview', () => {
    let req;
    let res;
    let mockRequest;

    beforeEach(() => {
        req = { body: {}, user: { id: 1 } };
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

        describe('getReviewsByProduct', () => {
            let response;
            let mockRequest;

            beforeEach(() => {
                response = {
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

            test('returns the reviews for the requested product', async () => {
                mockRequest.query.mockResolvedValueOnce({
                    recordset: [{ MaDanhGia: 1, SoSao: 5 }]
                });

                await getReviewsByProduct({ params: { productId: 7 } }, response);

                expect(mockRequest.input).toHaveBeenCalledWith('MaSP', 'Int', 7);
                expect(response.json).toHaveBeenCalledWith([{ MaDanhGia: 1, SoSao: 5 }]);
            });

            test('returns 500 when the review query fails', async () => {
                mockRequest.query.mockRejectedValueOnce(new Error('query failed'));

                await getReviewsByProduct({ params: { productId: 7 } }, response);

                expect(response.status).toHaveBeenCalledWith(500);
                expect(response.json).toHaveBeenCalledWith({ message: 'query failed' });
            });
        });

    test('returns 400 when the rating is outside the 1 to 5 range', async () => {
        req.body = { productId: 1, soSao: 6, binhLuan: 'Áo đẹp' };

        await addReview(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            message: 'Số sao phải từ 1 đến 5'
        });
    });

    test('returns success when the review is added', async () => {
        req.body = {
            productId: 1,
            soSao: 5,
            binhLuan: 'Chất vải mát, giao nhanh'
        };
        mockRequest.query.mockResolvedValueOnce({ rowsAffected: [1] });

        await addReview(req, res);

        expect(res.json).toHaveBeenCalledWith({
            message: 'Cảm ơn bạn đã đánh giá!'
        });
    });

    test('returns 500 when inserting the review fails', async () => {
        req.body = { productId: 1, soSao: 4, binhLuan: 'Tốt' };
        mockRequest.query.mockRejectedValueOnce(new Error('Insert DanhGia failed'));

        await addReview(req, res);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            message: 'Insert DanhGia failed'
        });
    });
});
