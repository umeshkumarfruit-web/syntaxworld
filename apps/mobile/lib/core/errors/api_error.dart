import 'package:dio/dio.dart';

/// Backend ka `{ error: { code, message } }` -> ek saaf error
class ApiError implements Exception {
  const ApiError(this.code, this.message, {this.status});

  final String code;
  final String message;
  final int? status;

  factory ApiError.from(Object e) {
    if (e is ApiError) return e;
    if (e is DioException) {
      final data = e.response?.data;
      if (data is Map && data['error'] is Map) {
        final err = data['error'] as Map;
        return ApiError(
          (err['code'] ?? 'ERROR').toString(),
          (err['message'] ?? 'Kuch galat hua').toString(),
          status: e.response?.statusCode,
        );
      }
      if (e.type == DioExceptionType.connectionError ||
          e.type == DioExceptionType.connectionTimeout ||
          e.type == DioExceptionType.receiveTimeout) {
        return const ApiError('NETWORK', 'Server se connect nahi hua. Internet / USB check karein.');
      }
      return ApiError('HTTP_${e.response?.statusCode ?? 0}', 'Request fail hui', status: e.response?.statusCode);
    }
    return ApiError('UNKNOWN', e.toString());
  }

  /// User ko dikhane layak message
  String get friendly => switch (code) {
        'INVALID_CREDENTIALS' => 'Email/phone ya password galat hai',
        'RATE_LIMITED' => 'Bahut baar koshish hui. Thodi der baad try karein.',
        'ACCOUNT_LOCKED' => 'Account kuch der ke liye lock hai',
        _ => message,
      };

  @override
  String toString() => '$code: $message';
}
