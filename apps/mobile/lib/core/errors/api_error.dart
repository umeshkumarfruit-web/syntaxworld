import 'package:dio/dio.dart';

/// Backend `{ error: { code, message } }` -> one clean error type for the UI.
class ApiError implements Exception {
  const ApiError(this.code, this.message, {this.status});

  final String code;
  final String message;
  final int? status;

  bool get isNetwork => code == 'NETWORK';
  bool get isNotFound => status == 404;
  bool get isForbidden => status == 403;

  factory ApiError.from(Object e) {
    if (e is ApiError) return e;
    if (e is DioException) {
      final data = e.response?.data;
      if (data is Map && data['error'] is Map) {
        final err = data['error'] as Map;
        return ApiError(
          (err['code'] ?? 'ERROR').toString(),
          (err['message'] ?? 'Something went wrong').toString(),
          status: e.response?.statusCode,
        );
      }
      if (e.type == DioExceptionType.connectionError ||
          e.type == DioExceptionType.connectionTimeout ||
          e.type == DioExceptionType.receiveTimeout ||
          e.type == DioExceptionType.sendTimeout) {
        return const ApiError('NETWORK', 'Cannot reach the server. Check your internet connection.');
      }
      final status = e.response?.statusCode;
      if (status == 429) {
        return const ApiError('RATE_LIMITED', 'Too many attempts', status: 429);
      }
      return ApiError('HTTP_${status ?? 0}', 'Request failed', status: status);
    }
    return const ApiError('UNKNOWN', 'Something went wrong');
  }

  /// Message that is safe and useful to show to the student
  String get friendly => status == 429
      ? 'Too many attempts. Please wait a few minutes and try again.'
      : switch (code) {
          // Backend returns the same code for an inactive account (no account enumeration)
          'INVALID_CREDENTIALS' => 'Incorrect email/phone or password, or the account is inactive.',
          'RATE_LIMITED' || 'THROTTLED' => 'Too many attempts. Please wait a few minutes and try again.',
          'ACCOUNT_LOCKED' => 'Your account is temporarily locked. Try again later.',
          'ACCOUNT_INACTIVE' || 'ACCOUNT_DISABLED' => 'Your account is inactive. Please contact your branch.',
          'ACCOUNT_EXISTS' => 'An account with this email or phone already exists. Please log in.',
          'WEAK_PASSWORD' => 'Password is too weak: use at least 10 characters with letters and numbers.',
          'FORBIDDEN' => 'You do not have access to this.',
          _ => message,
        };

  @override
  String toString() => '$code: $message';
}
