import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../features/attendance/presentation/attendance_screen.dart';
import '../features/auth/presentation/auth_controller.dart';
import '../features/auth/domain/session.dart';
import '../features/auth/presentation/forgot_password_screen.dart';
import '../features/auth/presentation/login_screen.dart';
import '../features/auth/presentation/register_screen.dart';
import '../features/batches/presentation/batch_screens.dart';
import '../features/courses/presentation/admission_requests_screen.dart';
import '../features/courses/presentation/course_detail_screen.dart';
import '../features/courses/presentation/courses_screen.dart';
import '../features/dashboard/presentation/home_screen.dart';
import '../features/lms/presentation/lecture_screens.dart';
import '../features/lms/presentation/student_lms_screens.dart';
import '../features/lms/presentation/trainer_lms_screens.dart';
import '../features/notifications/presentation/notifications_screens.dart';
import '../features/onboarding/presentation/onboarding_screen.dart';
import '../features/onboarding/presentation/splash_screen.dart';
import '../features/profile/presentation/profile_screen.dart';
import '../features/student_fees/presentation/fees_screen.dart';
import '../features/student_fees/presentation/pay_fees_screen.dart';
import '../features/support/presentation/support_screen.dart';
import '../features/trainer/presentation/trainer_attendance_screens.dart';
import '../features/trainer/presentation/trainer_batches_screens.dart';
import '../features/trainer/presentation/trainer_dashboard_screen.dart';
import '../features/trainer/presentation/trainer_profile_screens.dart';
import '../features/trainer/presentation/trainer_students_screens.dart';
import '../l10n/strings.dart';

const publicRoutes = {'/login', '/register', '/forgot-password'};

/// Screens used by both students and trainers
const sharedRoutes = {'/notifications', '/announcements', '/change-password'};

/// Home for the account type chosen at login (role checked by the backend at login time)
String homeFor(Session s) => s.asTrainer
    ? '/t/home'
    : s.asStudent
    ? '/home'
    : '/unsupported';

/// Where the app must go for the given state (null = stay). Pure so it can be unit tested.
/// The backend still enforces every permission; this only keeps the UI consistent.
String? redirectFor({required AuthState auth, required bool? onboardingDone, required String location}) {
  if (auth is AuthLoading || onboardingDone == null) return location == '/splash' ? null : '/splash';
  switch (auth) {
    case SignedOut():
      if (!onboardingDone) return location == '/onboarding' ? null : '/onboarding';
      return publicRoutes.contains(location) ? null : '/login';
    case SignedIn(:final session):
      final home = homeFor(session);
      if (location == '/splash' || location == '/onboarding' || publicRoutes.contains(location)) return home;
      if (location == '/unsupported') return home == '/unsupported' ? null : home;
      if (home == '/unsupported') return home;
      if (sharedRoutes.contains(location)) return null;
      // /t/... = trainer area, everything else = student area
      if (location.startsWith('/t/')) return session.asTrainer ? null : home;
      return session.asStudent ? null : home;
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
            routes: [GoRoute(path: '/learning', builder: (_, _) => const MyLearningScreen())],
          ),
          StatefulShellBranch(
            routes: [GoRoute(path: '/profile', builder: (_, _) => const ProfileScreen())],
          ),
        ],
      ),
      page('/courses/:id', (s) => CourseDetailScreen(courseId: s.pathParameters['id']!)),
      page('/admission-requests', (_) => const AdmissionRequestsScreen()),
      page('/fees', (_) => const FeesScreen()),
      page('/fees/pay/:id', (s) => PayFeesScreen(accountId: s.pathParameters['id']!)),
      page('/timetable', (_) => const TimetableScreen()),
      page('/my-batch', (_) => const MyBatchScreen()),
      page('/notifications', (_) => const NotificationsScreen()),
      page('/announcements', (_) => const AnnouncementsScreen()),
      page('/support', (_) => const SupportScreen()),
      page('/change-password', (_) => const ChangePasswordScreen()),
      StatefulShellRoute.indexedStack(
        builder: (_, _, shell) => TrainerShell(shell: shell),
        branches: [
          StatefulShellBranch(
            routes: [GoRoute(path: '/t/home', builder: (_, _) => const TrainerDashboardScreen())],
          ),
          StatefulShellBranch(
            routes: [GoRoute(path: '/t/batches', builder: (_, _) => const TrainerBatchesScreen())],
          ),
          StatefulShellBranch(
            routes: [GoRoute(path: '/t/attendance', builder: (_, _) => const TrainerAttendanceScreen())],
          ),
          StatefulShellBranch(
            routes: [GoRoute(path: '/t/learning', builder: (_, _) => const TrainerLmsHomeScreen())],
          ),
          StatefulShellBranch(
            routes: [GoRoute(path: '/t/profile', builder: (_, _) => const TrainerProfileScreen())],
          ),
        ],
      ),
      page('/t/batches/:id', (s) => TrainerBatchDetailScreen(batchId: s.pathParameters['id']!)),
      page('/t/students', (s) => TrainerStudentsScreen(batchId: s.uri.queryParameters['batchId'])),
      page('/t/students/:id', (s) => TrainerStudentDetailScreen(studentId: s.pathParameters['id']!)),
      page('/t/attendance/mark/:batchId', (s) => MarkAttendanceScreen(batchId: s.pathParameters['batchId']!)),
      page('/t/attendance/session/:id', (s) => SessionDetailScreen(sessionId: s.pathParameters['id']!)),
      page('/t/attendance/history', (s) => SessionHistoryScreen(batchId: s.uri.queryParameters['batchId'])),
      page('/t/timetable', (_) => const TimetableScreen()),
      page('/t/help', (_) => const TrainerHelpScreen()),
      page('/learn/course/:id', (s) => StudentCourseScreen(courseId: s.pathParameters['id']!)),
      page('/learn/lesson/:id', (s) => LessonScreen(lessonId: s.pathParameters['id']!)),
      page('/learn/materials', (s) => MaterialsScreen(courseId: s.uri.queryParameters['courseId'])),
      page('/learn/classes', (_) => const StudentLecturesScreen()),
      page('/learn/tests', (s) => StudentAssessmentsScreen(kind: s.uri.queryParameters['kind'] ?? 'test')),
      page('/learn/test/:id', (s) => AssessmentDetailScreen(id: s.pathParameters['id']!)),
      page('/learn/attempt/:id', (s) => AttemptScreen(attemptId: s.pathParameters['id']!)),
      page('/learn/result/:id', (s) => ResultScreen(attemptId: s.pathParameters['id']!)),
      page('/learn/assignments', (_) => const StudentAssignmentsScreen()),
      page('/learn/assignment/:id', (s) => StudentAssignmentScreen(id: s.pathParameters['id']!)),
      page('/learn/certificates', (_) => const CertificatesScreen()),
      page(
        '/t/lms/course/:id',
        (s) => TrainerCourseScreen(courseId: s.pathParameters['id']!, batchId: s.uri.queryParameters['batchId']!),
      ),
      page(
        '/t/lms/lesson-editor',
        (s) => LessonEditorScreen(
          moduleId: s.uri.queryParameters['moduleId']!,
          batchId: s.uri.queryParameters['batchId'],
          lesson: s.extra as Map<String, dynamic>?,
        ),
      ),
      page('/t/lms/questions/:courseId', (s) => QuestionBankScreen(courseId: s.pathParameters['courseId']!)),
      page('/t/lms/question-new/:courseId', (s) => QuestionFormScreen(courseId: s.pathParameters['courseId']!)),
      page(
        '/t/lms/assessment-new',
        (s) => AssessmentFormScreen(
          courseId: s.uri.queryParameters['courseId']!,
          batchId: s.uri.queryParameters['batchId']!,
        ),
      ),
      page('/t/lms/assessment/:id', (s) => TrainerAssessmentScreen(id: s.pathParameters['id']!)),
      page('/t/lms/assessment/:id/attempts', (s) => AttemptsScreen(assessmentId: s.pathParameters['id']!)),
      page('/t/lms/attempt/:id', (s) => AttemptReviewScreen(attemptId: s.pathParameters['id']!)),
      page(
        '/t/lms/assignment-new',
        (s) => AssignmentFormScreen(
          courseId: s.uri.queryParameters['courseId']!,
          batchId: s.uri.queryParameters['batchId']!,
        ),
      ),
      page('/t/lms/assignment/:id', (s) => TrainerAssignmentScreen(id: s.pathParameters['id']!)),
      page('/t/lms/submission/:id', (s) => SubmissionReviewScreen(id: s.pathParameters['id']!)),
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

/// Trainer bottom navigation: Dashboard, My Batches, Attendance, Learning, Profile
class TrainerShell extends StatelessWidget {
  const TrainerShell({super.key, required this.shell});

  final StatefulNavigationShell shell;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: shell,
      bottomNavigationBar: NavigationBar(
        selectedIndex: shell.currentIndex,
        onDestinationSelected: (i) => shell.goBranch(i, initialLocation: i == shell.currentIndex),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            selectedIcon: Icon(Icons.dashboard),
            label: S.navDashboard,
          ),
          NavigationDestination(
            icon: Icon(Icons.groups_outlined),
            selectedIcon: Icon(Icons.groups),
            label: S.navBatches,
          ),
          NavigationDestination(
            icon: Icon(Icons.fact_check_outlined),
            selectedIcon: Icon(Icons.fact_check),
            label: S.navAttendance,
          ),
          NavigationDestination(
            icon: Icon(Icons.menu_book_outlined),
            selectedIcon: Icon(Icons.menu_book),
            label: S.navLearning,
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline),
            selectedIcon: Icon(Icons.person),
            label: S.navProfile,
          ),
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
              const Text(S.notAStudentApp, textAlign: TextAlign.center),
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
