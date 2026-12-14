class AppError extends Error {
  constructor(statusCode, message, code = 'ERROR', details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function badRequest(message, details = null, code = 'BAD_REQUEST') {
  return new AppError(400, message, code, details);
}

function unauthorized(message = 'Vui lòng đăng nhập để tiếp tục', code = 'UNAUTHORIZED') {
  return new AppError(401, message, code);
}

function forbidden(message = 'Bạn không có quyền thực hiện thao tác này', code = 'FORBIDDEN') {
  return new AppError(403, message, code);
}

function notFound(message = 'Không tìm thấy tài nguyên', code = 'NOT_FOUND') {
  return new AppError(404, message, code);
}

function conflict(message, code = 'CONFLICT', details = null) {
  return new AppError(409, message, code, details);
}

module.exports = {
  AppError,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
};
