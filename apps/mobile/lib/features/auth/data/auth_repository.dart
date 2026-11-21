import 'package:dio/dio.dart';

import '../../../core/api/api_client.dart';
import '../../../core/errors/api_error.dart';
import '../domain/session.dart';

class AuthRepository {
  AuthRepository(this._api);

  final ApiClient _api;

  Future<void> login({
    required String instituteSlug,
    required String identifier,
    required String password,
  }) async {
    try {
      final r = await _api.dio.post<Map<String, dynamic>>(
        '/auth/login',
        options: Options(extra: {'noAuth': true}),
        data: {
          'instituteSlug': instituteSlug,
          'identifier': identifier,
          'password': password,
          'device': {'deviceUid': await _api.tokens.deviceUid(), 'platform': 'android'},
        },
      );
      final d = r.data!['data'] as Map<String, dynamic>;
      await _api.tokens.save(d['accessToken'] as String, d['refreshToken'] as String);
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  Future<Session?> restore() async {
    if (await _api.tokens.refreshToken == null) return null;
    try {
      return await me();
    } on ApiError catch (e) {
      if (e.status == 401) return null;
      rethrow;
    }
  }

  Future<Session> me() async {
    try {
      final r = await _api.dio.get<Map<String, dynamic>>('/auth/me');
      return Session.fromJson(r.data!['data'] as Map<String, dynamic>);
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  Future<void> logout() async {
    try {
      await _api.dio.post<void>('/auth/logout');
    } catch (_) {
      // server tak na pahunche tab bhi phone se tokens hata do
    }
    await _api.tokens.clear();
  }
}
