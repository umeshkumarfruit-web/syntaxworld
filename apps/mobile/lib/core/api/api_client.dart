import 'dart:async';

import 'package:dio/dio.dart';

import '../storage/token_store.dart';
import 'response_cache.dart';

/// Dio + auth interceptor.
/// - Har request par Bearer access token
/// - 401 par ek hi refresh (refresh lock): ek saath kai requests 401 paayein toh sab
///   usi ek refresh ka intezaar karti hain. Backend purana refresh token dobara dekhe
///   toh session band kar deta hai, isliye do refresh kabhi nahi.
/// - Refresh fail -> tokens clear + onSessionExpired (login screen)
class ApiClient {
  ApiClient({
    required String baseUrl,
    required this.tokens,
    this.onSessionExpired,
    HttpClientAdapter? adapter,
    this.cache,
  }) : dio = Dio(_options(baseUrl)),
       _refreshDio = Dio(_options(baseUrl)) {
    // tests inject a fake adapter; the app uses the default HTTP client
    if (adapter != null) {
      dio.httpClientAdapter = adapter;
      _refreshDio.httpClientAdapter = adapter;
    }
    dio.interceptors.add(InterceptorsWrapper(onRequest: _onRequest, onError: _onError));
  }

  final Dio dio;
  final Dio _refreshDio;
  final TokenStore tokens;

  /// [code] = server ka error code, jaise SESSION_REPLACED (doosre mobile par login)
  void Function(String? code)? onSessionExpired;

  // ---------------- fast start: pichla data turant, naya peeche se (stale-while-revalidate)
  /// null = cache band (tests)
  final ResponseCache? cache;

  /// Is app session mein jo URL server se aa chuke (ab seedha network)
  final Set<String> networkSeen = {};

  /// Background mein aaya naya data, agli read ke liye
  final Map<String, Map<String, dynamic>> pendingFresh = {};

  /// Abhi-abhi server se aaya data (screens ek saath dobara padhein toh duplicate request nahi)
  final Map<String, (DateTime, Map<String, dynamic>)> recent = {};

  /// Background data badla -> screens dobara padhein
  void Function()? onDataChanged;
  Timer? _changeDebounce;

  void notifyDataChanged() {
    _changeDebounce?.cancel();
    _changeDebounce = Timer(const Duration(milliseconds: 250), () => onDataChanged?.call());
  }

  /// Logout / naya user: purana data hatao
  Future<void> clearCache() async {
    networkSeen.clear();
    pendingFresh.clear();
    recent.clear();
    await cache?.clear();
  }

  Future<bool>? _refreshing;

  static BaseOptions _options(String baseUrl) => BaseOptions(
    baseUrl: baseUrl,
    connectTimeout: const Duration(seconds: 10),
    receiveTimeout: const Duration(seconds: 20),
    headers: {'accept': 'application/json'},
  );

  Future<void> _onRequest(RequestOptions o, RequestInterceptorHandler h) async {
    if (o.extra['noAuth'] != true) {
      final t = await tokens.accessToken;
      if (t != null) o.headers['authorization'] = 'Bearer $t';
    }
    h.next(o);
  }

  Future<void> _onError(DioException e, ErrorInterceptorHandler h) async {
    final o = e.requestOptions;
    if (e.response?.statusCode != 401 || o.extra['noAuth'] == true || o.extra['retried'] == true) {
      return h.next(e);
    }
    final ok = await refresh();
    if (!ok) return h.next(e);
    try {
      o.extra['retried'] = true;
      o.headers['authorization'] = 'Bearer ${await tokens.accessToken}';
      h.resolve(await dio.fetch(o));
    } on DioException catch (err) {
      h.next(err);
    }
  }

  /// Single-flight refresh
  Future<bool> refresh() {
    return _refreshing ??= _doRefresh().whenComplete(() => _refreshing = null);
  }

  Future<bool> _doRefresh() async {
    final rt = await tokens.refreshToken;
    if (rt == null) return false;
    try {
      final r = await _refreshDio.post<Map<String, dynamic>>('/auth/refresh', data: {'refreshToken': rt});
      final d = r.data!['data'] as Map<String, dynamic>;
      await tokens.save(d['accessToken'] as String, d['refreshToken'] as String);
      return true;
    } on DioException catch (e) {
      final code = e.response?.statusCode;
      // network fail par logout nahi; sirf jab server ne token mana kiya
      if (code == 401 || code == 403 || code == 400) {
        await tokens.clear();
        await clearCache();
        onSessionExpired?.call(_errorCode(e.response?.data));
      }
      return false;
    }
  }

  static String? _errorCode(Object? body) {
    if (body is Map && body['error'] is Map) {
      final c = (body['error'] as Map)['code'];
      if (c is String) return c;
    }
    return null;
  }
}
