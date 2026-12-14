const sql = require('mssql');
const { createMockRequest, createMockResponse } = require('../helpers/mockDb');
const reports = require('../../controllers/admin/reportController');

jest.mock('mssql', () => ({
    connect: jest.fn(),
    Date: 'Date'
}));

describe('admin report controller', () => {
    let requests;
    let pool;
    let response;

    beforeEach(() => {
        jest.restoreAllMocks();
        jest.clearAllMocks();
        requests = [];
        pool = {
            request: jest.fn(() => requests.shift())
        };
        sql.connect.mockResolvedValue(pool);
        response = createMockResponse();
        jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    function enqueueRequests(...results) {
        requests = results.map(result => {
            const request = createMockRequest();
            request.query.mockResolvedValueOnce(result);
            return request;
        });
    }

    test('getRevenue validates required parameters', async () => {
        await reports.getRevenue({ query: {} }, response);
        expect(response.status).toHaveBeenCalledWith(400);

        const customResponse = createMockResponse();
        await reports.getRevenue({ query: { type: 'custom' } }, customResponse);
        expect(customResponse.status).toHaveBeenCalledWith(400);

        const invalidResponse = createMockResponse();
        await reports.getRevenue({ query: { type: 'invalid' } }, invalidResponse);
        expect(invalidResponse.status).toHaveBeenCalledWith(400);
        expect(sql.connect).toHaveBeenCalledTimes(1);
    });

    test.each(['day', 'week', 'month', 'quarter', 'year', 'custom'])(
        'getRevenue supports the %s report type and aggregates rows',
        async type => {
            enqueueRequests(
                { recordset: [{ Label: '2026-06-15', Revenue: 100, OrderCount: 2 }] },
                { recordset: [{ CancelledCount: 1 }] }
            );
            const query = { type };
            if (type === 'custom') {
                query.startDate = '2026-06-01';
                query.endDate = '2026-06-30';
            }
            await reports.getRevenue({ query }, response);
            expect(response.json).toHaveBeenCalledWith({
                success: true,
                data: {
                    totalRevenue: 100,
                    totalOrders: 2,
                    cancelledOrders: 1,
                    chartData: [{ label: '2026-06-15', value: 100 }]
                }
            });
        }
    );

    test('getRevenue handles empty results and query errors', async () => {
        enqueueRequests(
            { recordset: [] },
            { recordset: [] }
        );
        await reports.getRevenue({ query: { type: 'day' } }, response);
        expect(response.json.mock.calls[0][0].data.totalRevenue).toBe(0);

        const failedRequest = createMockRequest();
        failedRequest.query.mockRejectedValueOnce(new Error('database failed'));
        requests = [failedRequest];
        const errorResponse = createMockResponse();
        await reports.getRevenue({ query: { type: 'week' } }, errorResponse);
        expect(errorResponse.status).toHaveBeenCalledWith(500);
    });

    test('getOrderDetails validates inputs and filters by all supported date types', async () => {
        await reports.getOrderDetails({ query: {} }, response);
        expect(response.status).toHaveBeenCalledWith(400);

        const customWithoutRange = createMockResponse();
        await reports.getOrderDetails({ query: { type: 'custom' } }, customWithoutRange);
        expect(customWithoutRange.status).toHaveBeenCalledWith(400);

        for (const type of ['day', 'week', 'month', 'quarter', 'year']) {
            enqueueRequests({ recordset: [{ MaDonHang: 1 }] });
            const caseResponse = createMockResponse();
            await reports.getOrderDetails({ query: { type } }, caseResponse);
            expect(caseResponse.json).toHaveBeenCalledWith({
                success: true,
                data: [{ MaDonHang: 1 }]
            });
        }

        enqueueRequests({ recordset: [] });
        const customResponse = createMockResponse();
        await reports.getOrderDetails({
            query: { type: 'custom', startDate: '2026-06-01', endDate: '2026-06-30' }
        }, customResponse);
        expect(customResponse.json).toHaveBeenCalledWith({
            success: true,
            data: []
        });
    });

    test('getOrderDetails tolerates unknown types and reports SQL errors', async () => {
        enqueueRequests({ recordset: [] });
        await reports.getOrderDetails({ query: { type: 'unknown' } }, response);
        expect(response.json).toHaveBeenCalled();

        const failedRequest = createMockRequest();
        failedRequest.query.mockRejectedValueOnce(new Error('database failed'));
        requests = [failedRequest];
        const errorResponse = createMockResponse();
        await reports.getOrderDetails({ query: { type: 'day' } }, errorResponse);
        expect(errorResponse.status).toHaveBeenCalledWith(500);
    });
});
