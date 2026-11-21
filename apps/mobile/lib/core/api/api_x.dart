import 'package:dio/dio.dart';

import '../errors/api_error.dart';
import 'api_client.dart';

typedef Json = Map<String, dynamic>;

/// A page of results from a list API (`{ data: [...], meta: { page, pageSize, total } }`)
class Paged<T> {
  const Paged(this.items, {required this.page, required this.pageSize, required this.total});

  final List<T> items;
  final int page;
  final int pageSize;
  final int total;

  bool get hasMore => page * pageSize < total;

  static Paged<T> fromJson<T>(Json j, T Function(Json) item) {
    final meta = (j['meta'] as Json?) ?? const {};
    final list = [for (final e in j['data'] as List) item(e as Json)];
    return Paged(
      list,
      page: (meta['page'] ?? 1) as int,
      pageSize: (meta['pageSize'] ?? list.length) as int,
      total: (meta['total'] ?? list.length) as int,
    );
  }
}

/// Small helpers so repositories stay short. Every error becomes [ApiError].
extension ApiX on ApiClient {
  Future<Json> getJson(String path, {Map<String, dynamic>? query}) async {
    try {
      final r = await dio.get<Json>(path, queryParameters: _clean(query));
      return r.data!;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  /// Returns the `data` field
  Future<T> getData<T>(String path, {Map<String, dynamic>? query}) async =>
      (await getJson(path, query: query))['data'] as T;

  Future<Json?> postJson(String path, {Object? body, bool noAuth = false}) async {
    try {
      final r = await dio.post<Json>(
        path,
        data: body ?? const <String, dynamic>{},
        options: Options(extra: {'noAuth': noAuth}),
      );
      return r.data;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  Future<Json?> patchJson(String path, Object body) async {
    try {
      return (await dio.patch<Json>(path, data: body)).data;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  /// Downloads bytes (receipt PDF, profile photo) with the auth header
  Future<List<int>> getBytes(String path) async {
    try {
      final r = await dio.get<List<int>>(path, options: Options(responseType: ResponseType.bytes));
      return r.data!;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  static Map<String, dynamic>? _clean(Map<String, dynamic>? q) => q == null
      ? null
      : {
          for (final e in q.entries)
            if (e.value != null) e.key: e.value,
        };
}
