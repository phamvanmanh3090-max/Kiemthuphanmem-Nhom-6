function createMockRequest() {
    return {
        input: jest.fn().mockReturnThis(),
        query: jest.fn()
    };
}

function createMockResponse() {
    return {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
        setHeader: jest.fn()
    };
}

function createMockTransaction(request) {
    return {
        begin: jest.fn().mockResolvedValue(undefined),
        commit: jest.fn().mockResolvedValue(undefined),
        rollback: jest.fn().mockResolvedValue(undefined),
        request: jest.fn().mockReturnValue(request)
    };
}

function configureSqlMocks(sql, requests, transaction) {
    sql.Request.mockImplementation(() => requests.shift());
    sql.Transaction.mockImplementation(() => transaction);
}

module.exports = {
    configureSqlMocks,
    createMockRequest,
    createMockResponse,
    createMockTransaction
};
