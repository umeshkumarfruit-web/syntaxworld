import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../features/auth/presentation/auth_controller.dart';
import '../features/auth/presentation/login_screen.dart';
import '../features/student_fees/presentation/fees_screen.dart';
import '../features/student_home/presentation/student_home_screen.dart';
import '../features/trainer_home/presentation/trainer_home_screen.dart';

/// GoRouter + role redirect: login ke baad student -> /student, trainer -> /trainer
final routerProvider = Provider<GoRouter>((ref) {
  final refresh = ValueNotifier<int>(0);
  ref.listen(authControllerProvider, (_, _) => refresh.value++);
  ref.onDispose(refresh.dispose);

  return GoRouter(
    initialLocation: '/splash',
    refreshListenable: refresh,
    redirect: (context, state) {
      final auth = ref.read(authControllerProvider);
      final loc = state.matchedLocation;
      return switch (auth) {
        AuthLoading() => loc == '/splash' ? null : '/splash',
        SignedOut() => loc == '/login' ? null : '/login',
        SignedIn(:final session) => () {
            final home = session.isStudent
                ? '/student'
                : session.isTrainer
                    ? '/trainer'
                    : '/unsupported';
            if (loc == '/splash' || loc == '/login') return home;
            if (loc.startsWith('/student') || loc == '/fees') return session.isStudent ? null : home;
            if (loc.startsWith('/trainer')) return session.isTrainer ? null : home;
            return null;
          }(),
      };
    },
    routes: [
      GoRoute(
        path: '/splash',
        builder: (_, _) => const Scaffold(body: Center(child: CircularProgressIndicator())),
      ),
      GoRoute(path: '/login', builder: (_, _) => const LoginScreen()),
      GoRoute(path: '/student', builder: (_, _) => const StudentHomeScreen()),
      GoRoute(path: '/fees', builder: (_, _) => const FeesScreen()),
      GoRoute(path: '/trainer', builder: (_, _) => const TrainerHomeScreen()),
      GoRoute(path: '/unsupported', builder: (_, _) => const _AdminOnly()),
    ],
  );
});

class _AdminOnly extends ConsumerWidget {
  const _AdminOnly();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'Yeh app students aur trainers ke liye hai. Admin web panel use karein.',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 16),
              OutlinedButton(
                onPressed: () => ref.read(authControllerProvider.notifier).logout(),
                child: const Text('Logout'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
