const multer = require('multer');
const upload = require('../controllers/uploadController');
const multerOptions = multer.mock.calls[0][0];
const storage = multer.diskStorage.mock.calls[0][0];

jest.mock('multer', () => {
    const mockMulter = jest.fn(() => ({
        array: jest.fn(() => jest.fn()),
        single: jest.fn(() => jest.fn())
    }));
    mockMulter.diskStorage = jest.fn(options => options);
    mockMulter.MulterError = class MulterError extends Error {
        constructor(code, message) {
            super(message || code);
            this.code = code;
        }
    };
    return mockMulter;
});

function createResponse() {
    return {
        status: jest.fn().mockReturnThis(),
        json: jest.fn()
    };
}

describe('uploadController', () => {
    beforeEach(() => {
        jest.restoreAllMocks();
        jest.clearAllMocks();
        jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    test('configures image-only storage and unique file names', () => {
        const destinationCallback = jest.fn();
        storage.destination({}, {}, destinationCallback);
        expect(destinationCallback).toHaveBeenCalledWith(
            null,
            expect.stringContaining('frontend\\client\\asset')
        );

        const filenameCallback = jest.fn();
        storage.filename({}, {
            fieldname: 'image',
            originalname: 'shirt.png'
        }, filenameCallback);
        expect(filenameCallback.mock.calls[0][1]).toMatch(/^image-\d+-\d+\.png$/);

        const fileFilter = multerOptions.fileFilter;
        const accept = jest.fn();
        fileFilter({}, { mimetype: 'image/png' }, accept);
        expect(accept).toHaveBeenCalledWith(null, true);
        const reject = jest.fn();
        fileFilter({}, { mimetype: 'text/plain' }, reject);
        expect(reject.mock.calls[0][0].message).toBe('Chỉ chấp nhận file ảnh!');
    });

    test('uploadMultipleImages handles success, empty files, and upload errors', () => {
        const successResponse = createResponse();
        upload.uploadMultipleImages[2]({
            files: [{ filename: 'one.png' }, { filename: 'two.jpg' }]
        }, successResponse);
        expect(successResponse.json).toHaveBeenCalledWith({
            success: true,
            message: 'Upload thành công!',
            imagePaths: ['/asset/one.png', '/asset/two.jpg'],
            count: 2
        });

        const emptyResponse = createResponse();
        upload.uploadMultipleImages[2]({ files: [] }, emptyResponse);
        expect(emptyResponse.status).toHaveBeenCalledWith(400);

        const errorResponse = createResponse();
        const error = new Error('multer failed');
        upload.uploadMultipleImages[1](error, {}, errorResponse, jest.fn());
        expect(errorResponse.status).toHaveBeenCalledWith(400);

        const sizeResponse = createResponse();
        upload.uploadMultipleImages[1](
            new multer.MulterError('LIMIT_FILE_SIZE'),
            {},
            sizeResponse,
            jest.fn()
        );
        expect(sizeResponse.json).toHaveBeenCalledWith({
            success: false,
            message: 'File quá lớn! Tối đa 5MB'
        });

        const countResponse = createResponse();
        upload.uploadMultipleImages[1](
            new multer.MulterError('LIMIT_FILE_COUNT'),
            {},
            countResponse,
            jest.fn()
        );
        expect(countResponse.json).toHaveBeenCalledWith({
            success: false,
            message: 'Quá nhiều file! Tối đa 10 ảnh'
        });
    });

    test('uploadSingleImage handles success, missing files, other multer errors, and next', () => {
        const successResponse = createResponse();
        upload.uploadImage[2]({
            file: { filename: 'single.png' }
        }, successResponse);
        expect(successResponse.json).toHaveBeenCalledWith({
            success: true,
            message: 'Upload thành công!',
            imagePath: '/asset/single.png',
            filename: 'single.png'
        });

        const emptyResponse = createResponse();
        upload.uploadImage[2]({}, emptyResponse);
        expect(emptyResponse.status).toHaveBeenCalledWith(400);

        const errorResponse = createResponse();
        upload.uploadImage[1](
            new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'unexpected'),
            {},
            errorResponse,
            jest.fn()
        );
        expect(errorResponse.json).toHaveBeenCalledWith({
            success: false,
            message: 'unexpected'
        });

        const next = jest.fn();
        upload.uploadImage[1](null, {}, createResponse(), next);
        expect(next).toHaveBeenCalledTimes(1);
    });

    test('upload handlers catch malformed request objects', () => {
        const multiResponse = createResponse();
        const singleResponse = createResponse();
        const filesReq = {};
        const fileReq = {};
        Object.defineProperty(filesReq, 'files', {
            get() {
                throw new Error('read files failed');
            }
        });
        Object.defineProperty(fileReq, 'file', {
            get() {
                throw new Error('read file failed');
            }
        });

        upload.uploadMultipleImages[2](filesReq, multiResponse);
        upload.uploadImage[2](fileReq, singleResponse);
        expect(multiResponse.status).toHaveBeenCalledWith(500);
        expect(singleResponse.status).toHaveBeenCalledWith(500);
    });
});
