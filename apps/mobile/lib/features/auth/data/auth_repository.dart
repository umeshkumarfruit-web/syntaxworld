import '../../../core/api/api_client.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../shared/models/ref.dart';
import '../domain/session.dart';

/// Registration input. Only fields the backend `POST /auth/register` accepts.
class RegisterInput {
  const RegisterInput({
    required this.fullName,
    required this.branchId,
    required this.password,
    this.email,
    this.phone,
    this.dob,
    this.address,
    this.guardianName,
    this.guardianPhone,
    this.guardianRelation = 'guardian',
  });

  final String fullName;
  final String branchId;
  final String password;
  final String? email;
  final String? phone;
  final String? dob;
  final String? address;
  final String? guardianName;
  final String? guardianPhone;
  final String guardianRelation;

  Json toJson(String instituteSlug) => {
    'instituteSlug': instituteSlug,
    'fullName': fullName.trim(),
    'branchId': branchId,
    'password': password,
    if (email != null && email!.trim().isNotEmpty) 'email': email!.trim().toLowerCase(),
    'phone': ?phone,
    'dob': ?dob,
    if (address != null && address!.trim().isNotEmpty) 'address': address!.trim(),
    if (guardianName != null && guardianName!.trim().isNotEmpty && guardianPhone != null)
      'guardian': {'name': guardianName!.trim(), 'phone': guardianPhone, 'relation': guardianRelation},
  };
}

class AuthRepository {
  AuthRepository(this._api);

  final ApiClient _api;

  Future<void> login({
    required String instituteSlug,
    required String identifier,
    required String password,
    required AccountType loginAs,
  }) async {
    final r = await _api.postJson(
      '/auth/login',
      noAuth: true,
      body: {
        'instituteSlug': instituteSlug,
        'identifier': identifier,
        'password': password,
        'loginAs': loginAs.name,
        'device': {'deviceUid': await _api.tokens.deviceUid(), 'platform': 'android'},
      },
    );
    final d = r!['data'] as Json;
    await _api.clearCache(); // naya user: pichle user ka data nahi
    await _api.tokens.save(d['accessToken'] as String, d['refreshToken'] as String);
    await _api.tokens.setLoginAs(loginAs.name);
  }

  /// Branch names for the registration form (public, names only)
  Future<({String institute, List<NamedRef> branches})> publicBranches(String instituteSlug) async {
    final d = await _api.getData<Json>('/public/branches', query: {'instituteSlug': instituteSlug});
    return (
      institute: (d['institute'] as Json)['name'] as String,
      branches: [for (final b in d['branches'] as List) NamedRef.fromJson(b as Json)],
    );
  }

  /// Creates the account; the backend generates the official Student ID
  Future<String?> register(String instituteSlug, RegisterInput input) async {
    final r = await _api.postJson('/auth/register', noAuth: true, body: input.toJson(instituteSlug));
    return (r!['data'] as Json)['studentCode'] as String?;
  }

  /// Always the same answer from the server (does not reveal whether the account exists).
  /// Returns false when the server cannot send reset codes (no SMS/email provider):
  /// then the branch office resets the password.
  Future<bool> forgotPassword(String instituteSlug, String identifier) async {
    final r = await _api.postJson(
      '/auth/forgot-password',
      noAuth: true,
      body: {'instituteSlug': instituteSlug, 'identifier': identifier.trim()},
    );
    final data = r?['data'];
    return data is Map ? data['selfService'] != false : true;
  }

  /// 6-digit code from the email + the same email / mobile used in step 1
  Future<void> resetPassword({
    required String instituteSlug,
    required String identifier,
    required String code,
    required String newPassword,
  }) => _api.postJson(
    '/auth/reset-password',
    noAuth: true,
    body: {
      'instituteSlug': instituteSlug,
      'identifier': identifier.trim(),
      'code': code.trim(),
      'newPassword': newPassword,
    },
  );

  Future<Session?> restore() async {
    if (await _api.tokens.refreshToken == null) return null;
    try {
      return await me();
    } on ApiError catch (e) {
      if (e.status == 401) return null;
      rethrow;
    }
  }

  Future<Session> me() async =>
      Session.fromJson(await _api.getData<Json>('/auth/me')).withMode(AccountType.parse(await _api.tokens.loginAs));

  Future<void> logout() async {
    try {
      // Revokes this device's refresh token on the server
      await _api.dio.post<void>('/auth/logout');
    } catch (_) {
      // Even if the server is unreachable, remove tokens from the phone
    }
    await _api.tokens.clear();
    await _api.clearCache();
  }
}
