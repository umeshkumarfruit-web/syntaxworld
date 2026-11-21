import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:syntaxworld_mobile/app/router.dart';
import 'package:syntaxworld_mobile/core/api/api_client.dart';
import 'package:syntaxworld_mobile/core/storage/token_store.dart';
import 'package:syntaxworld_mobile/features/auth/data/auth_repository.dart';
import 'package:syntaxworld_mobile/features/auth/domain/session.dart';
import 'package:syntaxworld_mobile/features/auth/presentation/auth_controller.dart';

import 'helpers.dart';

const _access1 = 'access-token-1-xxxxxxxxxxxxxxxxxxxx';
const _refresh1 = 'refresh-token-1-xxxxxxxxxxxxxxxxxxx';
const _access2 = 'access-token-2-xxxxxxxxxxxxxxxxxxxx';
const _refresh2 = 'refresh-token-2-xxxxxxxxxxxxxxxxxxx';

Session session(String role) => Session.fromJson({
  'user': {'id': 'u1', 'email': 's@x.test', 'phone': null},
  'institute': {'name': 'Syntax World'},
  'roles': [
    {'key': role},
  ],
  'permissions': <String>[],
});

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  group('token storage', () {
    test('save / read / clear', () async {
      final t = TokenStore();
      expect(await t.accessToken, isNull);
      await t.save(_access1, _refresh1);
      expect(await t.accessToken, _access1);
      expect(await t.refreshToken, _refresh1);
      await t.clear();
      expect(await t.accessToken, isNull);
      expect(await t.refreshToken, isNull);
    });

    test('onboarding flag is remembered', () async {
      final t = TokenStore();
      expect(await t.onboardingDone, isFalse);
      await t.setOnboardingDone();
      expect(await TokenStore().onboardingDone, isTrue);
    });
  });

  group('token refresh', () {
    test('expired access token: one refresh, then the request is retried', () async {
      var refreshCalls = 0;
      final adapter = FakeAdapter((o) {
        if (o.path == '/auth/refresh') {
          refreshCalls++;
          return (
            status: 200,
            body: {
              'data': {'accessToken': _access2, 'refreshToken': _refresh2},
            },
          );
        }
        final auth = o.headers['authorization'];
        return auth == 'Bearer $_access2'
            ? (status: 200, body: {'data': 'ok'})
            : (status: 401, body: apiError('UNAUTHORIZED', 'expired', 401));
      });
      final tokens = TokenStore();
      await tokens.save(_access1, _refresh1);
      final api = ApiClient(baseUrl: 'http://test', tokens: tokens, adapter: adapter);

      // three parallel requests -> only ONE refresh (old refresh token is never reused)
      final rs = await Future.wait([for (var i = 0; i < 3; i++) api.dio.get<Map<String, dynamic>>('/me/profile')]);
      expect(rs.map((r) => r.data!['data']), everyElement('ok'));
      expect(refreshCalls, 1);
      expect(await tokens.accessToken, _access2);
      expect(await tokens.refreshToken, _refresh2);
    });

    test('refresh rejected by server: tokens cleared and session expired', () async {
      var expired = false;
      final adapter = FakeAdapter(
        (o) => o.path == '/auth/refresh'
            ? (status: 401, body: apiError('INVALID_REFRESH', 'revoked', 401))
            : (status: 401, body: apiError('UNAUTHORIZED', 'expired', 401)),
      );
      final tokens = TokenStore();
      await tokens.save(_access1, _refresh1);
      final api = ApiClient(
        baseUrl: 'http://test',
        tokens: tokens,
        adapter: adapter,
        onSessionExpired: () => expired = true,
      );
      await expectLater(api.dio.get<void>('/me/fees'), throwsA(anything));
      expect(expired, isTrue);
      expect(await tokens.refreshToken, isNull);
    });

    test('network failure during refresh does NOT log the student out', () async {
      final adapter = FakeAdapter(
        (o) => o.path == '/auth/refresh'
            ? (status: 503, body: null)
            : (status: 401, body: apiError('UNAUTHORIZED', 'expired', 401)),
      );
      final tokens = TokenStore();
      await tokens.save(_access1, _refresh1);
      final api = ApiClient(baseUrl: 'http://test', tokens: tokens, adapter: adapter);
      await expectLater(api.dio.get<void>('/me/fees'), throwsA(anything));
      expect(await tokens.refreshToken, _refresh1);
    });
  });

  test('logout revokes on the server and clears tokens even if the server is down', () async {
    final adapter = FakeAdapter((o) => (status: 500, body: null));
    final tokens = TokenStore();
    await tokens.save(_access1, _refresh1);
    final repo = AuthRepository(ApiClient(baseUrl: 'http://test', tokens: tokens, adapter: adapter));
    await repo.logout();
    expect(adapter.calls.single.path, '/auth/logout');
    expect(await tokens.accessToken, isNull);
    expect(await tokens.refreshToken, isNull);
  });

  test('registration sends only backend-supported fields; never a Student ID', () {
    final body = const RegisterInput(
      fullName: ' Rahul Singh ',
      branchId: 'b1',
      password: 'Strongpass2026',
      phone: '+919876543210',
      email: '',
      guardianName: 'Ramesh',
      guardianPhone: '+919811112222',
      guardianRelation: 'father',
    ).toJson('syntax-world');
    expect(body['fullName'], 'Rahul Singh');
    expect(body.containsKey('email'), isFalse);
    expect(body.containsKey('studentCode'), isFalse);
    expect((body['guardian'] as Map)['relation'], 'father');
  });

  group('protected routes', () {
    String? go(AuthState a, String loc, {bool? onboarded = true}) =>
        redirectFor(auth: a, onboardingDone: onboarded, location: loc);

    test('loading -> splash; first launch -> onboarding', () {
      expect(go(const AuthLoading(), '/home'), '/splash');
      expect(go(const SignedOut(), '/login', onboarded: null), '/splash');
      expect(go(const SignedOut(), '/login', onboarded: false), '/onboarding');
    });

    test('signed out users cannot open student screens', () {
      for (final loc in ['/home', '/fees', '/attendance', '/profile', '/courses/abc', '/notifications']) {
        expect(go(const SignedOut(), loc), '/login', reason: loc);
      }
      expect(go(const SignedOut(), '/register'), isNull);
      expect(go(const SignedOut(), '/forgot-password'), isNull);
    });

    test('students land on home; non-students cannot open student screens', () {
      expect(go(SignedIn(session('student')), '/login'), '/home');
      expect(go(SignedIn(session('student')), '/fees'), isNull);
      expect(go(SignedIn(session('student')), '/trainer'), '/home');
      expect(go(SignedIn(session('trainer')), '/fees'), '/trainer');
      expect(go(SignedIn(session('branch_admin')), '/home'), '/unsupported');
      expect(go(SignedIn(session('branch_admin')), '/unsupported'), isNull);
    });
  });
}
