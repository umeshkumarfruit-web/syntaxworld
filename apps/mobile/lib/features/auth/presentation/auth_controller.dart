import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers.dart';
import '../data/auth_repository.dart';
import '../domain/session.dart';

final authRepositoryProvider = Provider<AuthRepository>(
  (ref) => AuthRepository(ref.watch(apiClientProvider)),
);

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
      state = const SignedOut(reason: 'Session khatam ho gaya. Dobara login karein.');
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
      state = const SignedOut(reason: 'Server se connect nahi hua');
    }
  }

  /// Error ho toh throw karta hai (screen message dikhati hai)
  Future<void> login(String identifier, String password) async {
    await _repo.login(
      instituteSlug: ref.read(configProvider).instituteSlug,
      identifier: identifier,
      password: password,
    );
    state = SignedIn(await _repo.me());
  }

  Future<void> logout() async {
    await _repo.logout();
    state = const SignedOut();
  }
}

final authControllerProvider = NotifierProvider<AuthController, AuthState>(AuthController.new);
