import 'dart:convert';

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
    final q = _clean(query);
    final c = cache;
    if (c == null) return _fetch(path, q);
    final key = _key(path, q);

    // Background mein aaya naya data (screen refresh ke liye)
    final fresh = pendingFresh.remove(key);
    if (fresh != null) return fresh;

    // Is session mein pehle aa chuka: hamesha server (pull-to-refresh, payment ke baad, ...)
    if (networkSeen.contains(key)) {
      final hit = recent[key];
      if (hit != null && DateTime.now().difference(hit.$1) < const Duration(seconds: 3)) return hit.$2;
      final j = await _fetch(path, q);
      recent[key] = (DateTime.now(), j);
      c.write(key, j).ignore();
      return j;
    }
    networkSeen.add(key);

    // App khulne ke baad pehli baar: phone par pichla data ho toh turant, naya peeche se
    final cached = await c.read(key);
    if (cached == null) {
      final j = await _fetch(path, q);
      recent[key] = (DateTime.now(), j);
      c.write(key, j).ignore();
      return j;
    }
    _fetch(path, q).then((j) {
      recent[key] = (DateTime.now(), j);
      c.write(key, j).ignore();
      if (jsonEncode(j) != jsonEncode(cached)) {
        pendingFresh[key] = j;
        notifyDataChanged();
      }
    }, onError: (_) {}).ignore();
    return cached;
  }

  Future<Json> _fetch(String path, Map<String, dynamic>? q) async {
    try {
      final r = await dio.get<Json>(path, queryParameters: q);
      return r.data!;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  static String _key(String path, Map<String, dynamic>? q) {
    if (q == null || q.isEmpty) return path;
    final keys = q.keys.toList()..sort();
    return '$path?${keys.map((k) => '$k=${q[k]}').join('&')}';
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
