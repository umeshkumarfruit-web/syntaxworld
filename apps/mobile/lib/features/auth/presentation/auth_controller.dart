import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers.dart';
import '../data/auth_repository.dart';
import '../domain/session.dart';

final authRepositoryProvider = Provider<AuthRepository>((ref) => AuthRepository(ref.watch(apiClientProvider)));

sealed class AuthState {
  const AuthState();
}

class AuthLoading extends AuthState {
  const AuthLoading();
}

class SignedOut extends AuthState {
  const SignedOut({this.reason});
  final String? reason;
}

class SignedIn extends AuthState {
  const SignedIn(this.session);
  final Session session;
}

class AuthController extends Notifier<AuthState> {
  @override
  AuthState build() {
    ref.watch(apiClientProvider).onSessionExpired = () {
      state = const SignedOut(reason: 'Your session has expired. Please log in again.');
    };
    _restore();
    return const AuthLoading();
  }

  AuthRepository get _repo => ref.read(authRepositoryProvider);

  Future<void> _restore() async {
    try {
      final s = await _repo.restore();
      state = s == null ? const SignedOut() : SignedIn(s);
    } catch (_) {
      state = const SignedOut(reason: 'Cannot reach the server. Check your connection and try again.');
    }
  }

  /// Throws on error (the screen shows the message)
  Future<void> login(String identifier, String password, {AccountType type = AccountType.student}) async {
    await _repo.login(
      instituteSlug: ref.read(configProvider).instituteSlug,
      identifier: identifier,
      password: password,
      loginAs: type,
    );
    state = SignedIn(await _repo.me());
  }

  Future<void> logout() async {
    await _repo.logout();
    state = const SignedOut();
  }
}

final authControllerProvider = NotifierProvider<AuthController, AuthState>(AuthController.new);

/// Every data repository watches this, so all cached student data is dropped on logout / user change.
final currentUserIdProvider = Provider<String?>((ref) {
  final a = ref.watch(authControllerProvider);
  return a is SignedIn ? a.session.userId : null;
});

/// Onboarding: shown once per install. null = still loading.
class OnboardingController extends Notifier<bool?> {
  @override
  bool? build() {
    ref.read(tokenStoreProvider).onboardingDone.then((v) => state = v, onError: (_) => state = true);
    return null;
  }

  Future<void> finish() async {
    state = true;
    await ref.read(tokenStoreProvider).setOnboardingDone();
  }
}

final onboardingProvider = NotifierProvider<OnboardingController, bool?>(OnboardingController.new);
