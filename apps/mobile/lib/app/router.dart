import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../features/attendance/presentation/attendance_screen.dart';
import '../features/auth/presentation/auth_controller.dart';
import '../features/auth/presentation/forgot_password_screen.dart';
import '../features/auth/presentation/login_screen.dart';
import '../features/auth/presentation/register_screen.dart';
import '../features/batches/presentation/batch_screens.dart';
import '../features/courses/presentation/admission_requests_screen.dart';
import '../features/courses/presentation/course_detail_screen.dart';
import '../features/courses/presentation/courses_screen.dart';
import '../features/dashboard/presentation/home_screen.dart';
import '../features/learning/presentation/learning_screen.dart';
import '../features/notifications/presentation/notifications_screens.dart';
import '../features/onboarding/presentation/onboarding_screen.dart';
import '../features/onboarding/presentation/splash_screen.dart';
import '../features/profile/presentation/profile_screen.dart';
import '../features/student_fees/presentation/fees_screen.dart';
import '../features/support/presentation/support_screen.dart';
import '../features/trainer_home/presentation/trainer_home_screen.dart';

const publicRoutes = {'/login', '/register', '/forgot-password'};

/// Where the app must go for the given state (null = stay). Pure so it can be unit tested.
/// The backend still enforces every permission; this only keeps the UI consistent.
String? redirectFor({required AuthState auth, required bool? onboardingDone, required String location}) {
  if (auth is AuthLoading || onboardingDone == null) return location == '/splash' ? null : '/splash';
  switch (auth) {
    case SignedOut():
      if (!onboardingDone) return location == '/onboarding' ? null : '/onboarding';
      return publicRoutes.contains(location) ? null : '/login';
    case SignedIn(:final session):
      final home = session.isStudent
          ? '/home'
          : session.isTrainer
          ? '/trainer'
          : '/unsupported';
      if (location == '/splash' || location == '/onboarding' || publicRoutes.contains(location)) return home;
      if (location == '/trainer') return session.isTrainer ? null : home;
      if (location == '/unsupported') return home == '/unsupported' ? null : home;
      return session.isStudent ? null : home; // every other screen is student-only
    case AuthLoading():
      return null;
  }
}

final _rootKey = GlobalKey<NavigatorState>();

final routerProvider = Provider<GoRouter>((ref) {
  final refresh = ValueNotifier<int>(0);
  ref
    ..listen(authControllerProvider, (_, _) => refresh.value++)
    ..listen(onboardingProvider, (_, _) => refresh.value++)
    ..onDispose(refresh.dispose);

  GoRoute page(String path, Widget Function(GoRouterState s) build) =>
      GoRoute(path: path, parentNavigatorKey: _rootKey, builder: (_, s) => build(s));

  return GoRouter(
    navigatorKey: _rootKey,
    initialLocation: '/splash',
    refreshListenable: refresh,
    redirect: (context, state) => redirectFor(
      auth: ref.read(authControllerProvider),
      onboardingDone: ref.read(onboardingProvider),
      location: state.matchedLocation,
    ),
    routes: [
      GoRoute(path: '/splash', builder: (_, _) => const SplashScreen()),
      GoRoute(path: '/onboarding', builder: (_, _) => const OnboardingScreen()),
      GoRoute(path: '/login', builder: (_, _) => const LoginScreen()),
      GoRoute(path: '/register', builder: (_, _) => const RegisterScreen()),
      GoRoute(path: '/forgot-password', builder: (_, _) => const ForgotPasswordScreen()),
      StatefulShellRoute.indexedStack(
        builder: (_, _, shell) => StudentShell(shell: shell),
        branches: [
          StatefulShellBranch(
            routes: [GoRoute(path: '/home', builder: (_, _) => const HomeScreen())],
          ),
          StatefulShellBranch(
            routes: [GoRoute(path: '/courses', builder: (_, _) => const CoursesScreen())],
          ),
          StatefulShellBranch(
            routes: [GoRoute(path: '/attendance', builder: (_, _) => const AttendanceScreen())],
          ),
          StatefulShellBranch(
            routes: [GoRoute(path: '/learning', builder: (_, _) => const LearningScreen())],
          ),
          StatefulShellBranch(
            routes: [GoRoute(path: '/profile', builder: (_, _) => const ProfileScreen())],
          ),
        ],
      ),
      page('/courses/:id', (s) => CourseDetailScreen(courseId: s.pathParameters['id']!)),
      page('/admission-requests', (_) => const AdmissionRequestsScreen()),
      page('/fees', (_) => const FeesScreen()),
      page('/timetable', (_) => const TimetableScreen()),
      page('/my-batch', (_) => const MyBatchScreen()),
      page('/notifications', (_) => const NotificationsScreen()),
      page('/announcements', (_) => const AnnouncementsScreen()),
      page('/support', (_) => const SupportScreen()),
      page('/change-password', (_) => const ChangePasswordScreen()),
      GoRoute(path: '/trainer', builder: (_, _) => const TrainerHomeScreen()),
      GoRoute(path: '/unsupported', builder: (_, _) => const _NotAStudent()),
    ],
  );
});

/// Bottom navigation: Home, Courses, Attendance, Learning, Profile (each tab keeps its state)
class StudentShell extends StatelessWidget {
  const StudentShell({super.key, required this.shell});

  final StatefulNavigationShell shell;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: shell,
      bottomNavigationBar: NavigationBar(
        selectedIndex: shell.currentIndex,
        onDestinationSelected: (i) => shell.goBranch(i, initialLocation: i == shell.currentIndex),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.school_outlined), selectedIcon: Icon(Icons.school), label: 'Courses'),
          NavigationDestination(
            icon: Icon(Icons.event_available_outlined),
            selectedIcon: Icon(Icons.event_available),
            label: 'Attendance',
          ),
          NavigationDestination(
            icon: Icon(Icons.menu_book_outlined),
            selectedIcon: Icon(Icons.menu_book),
            label: 'Learning',
          ),
          NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Profile'),
        ],
      ),
    );
  }
}

class _NotAStudent extends ConsumerWidget {
  const _NotAStudent();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.admin_panel_settings_outlined, size: 48),
              const SizedBox(height: 12),
              const Text(
                'This app is for Syntax World students. Staff should use the admin web panel.',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 16),
              OutlinedButton(
                onPressed: () => ref.read(authControllerProvider.notifier).logout(),
                child: const Text('Log out'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
