const jwt = require('jsonwebtoken');
const authMiddleware = require('../../middleware/authMiddleware');
const adminMiddleware = require('../../middleware/adminMiddleware');

jest.mock('jsonwebtoken', () => ({
    verify: jest.fn()
}));

function createRequest(token) {
    return {
        header: jest.fn().mockReturnValue(token)
    };
}

function createResponse() {
    return {
        status: jest.fn().mockReturnThis(),
        json: jest.fn()
    };
}

describe('authentication middleware', () => {
    beforeEach(() => jest.clearAllMocks());

    test('rejects a missing token', () => {
        const response = createResponse();
        const next = jest.fn();
        authMiddleware(createRequest(undefined), response, next);
        expect(response.status).toHaveBeenCalledWith(401);
        expect(next).not.toHaveBeenCalled();
    });

    test('rejects invalid tokens and accepts a valid Bearer token', () => {
        const invalidResponse = createResponse();
        jwt.verify.mockImplementationOnce(() => {
            throw new Error('expired');
        });
        authMiddleware(createRequest('Bearer bad-token'), invalidResponse, jest.fn());
        expect(invalidResponse.status).toHaveBeenCalledWith(400);

        const request = createRequest('Bearer valid-token');
        const response = createResponse();
        const next = jest.fn();
        jwt.verify.mockReturnValueOnce({ id: 2, role: 'User' });
        authMiddleware(request, response, next);
        expect(request.user).toEqual({ id: 2, role: 'User' });
        expect(next).toHaveBeenCalledTimes(1);
    });
});

describe('admin authorization middleware', () => {
    beforeEach(() => jest.clearAllMocks());

    test('rejects a missing token and an invalid token', () => {
        const missingResponse = createResponse();
        adminMiddleware(createRequest(undefined), missingResponse, jest.fn());
        expect(missingResponse.status).toHaveBeenCalledWith(401);

        const invalidResponse = createResponse();
        jwt.verify.mockImplementationOnce(() => {
            throw new Error('invalid');
        });
        adminMiddleware(createRequest('Bearer bad'), invalidResponse, jest.fn());
        expect(invalidResponse.status).toHaveBeenCalledWith(400);
    });

    test('denies regular users and accepts the Admin role aliases', () => {
        const deniedResponse = createResponse();
        jwt.verify.mockReturnValueOnce({ id: 4, role: 'User' });
        adminMiddleware(createRequest('Bearer user'), deniedResponse, jest.fn());
        expect(deniedResponse.status).toHaveBeenCalledWith(403);

        const request = createRequest('Bearer admin');
        const response = createResponse();
        const next = jest.fn();
        jwt.verify.mockReturnValueOnce({ id: 5, VaiTro: 'Admin' });
        adminMiddleware(request, response, next);
        expect(request.user).toEqual({ id: 5, VaiTro: 'Admin' });
        expect(next).toHaveBeenCalledTimes(1);
    });
});
