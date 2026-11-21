import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

/// Fake HTTP server for tests: route -> handler. Records every request.
class FakeAdapter implements HttpClientAdapter {
  FakeAdapter(this.handler);

  final ({int status, Object? body}) Function(RequestOptions o) handler;
  final List<RequestOptions> calls = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    calls.add(options);
    await Future<void>.delayed(const Duration(milliseconds: 5));
    final r = handler(options);
    return ResponseBody.fromString(
      r.body == null ? '' : jsonEncode(r.body),
      r.status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

Map<String, Object> apiError(String code, String message, int status) => {
  'error': {'code': code, 'message': message, 'status': status},
};
