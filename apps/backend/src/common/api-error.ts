import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * App ke saare jaan-boojh kar diye gaye errors isi se.
 * Response: { error: { code, status, message, details, requestId } }
 */
export class ApiError extends HttpException {
  constructor(
    status: HttpStatus,
    public readonly code: string,
    message: string,
    public readonly details: unknown[] = [],
  ) {
    super({ code, message, details }, status);
  }

  static unauthenticated(message = 'Authentication required', code = 'UNAUTHENTICATED'): ApiError {
    return new ApiError(HttpStatus.UNAUTHORIZED, code, message);
  }

  static forbidden(
    message = 'You do not have permission for this action',
    code = 'FORBIDDEN',
  ): ApiError {
    return new ApiError(HttpStatus.FORBIDDEN, code, message);
  }

  static notFound(message = 'Resource not found'): ApiError {
    return new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', message);
  }

  static conflict(code: string, message: string): ApiError {
    return new ApiError(HttpStatus.CONFLICT, code, message);
  }

  static unprocessable(code: string, message: string, details: unknown[] = []): ApiError {
    return new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, code, message, details);
  }
}
