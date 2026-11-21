import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:syntaxworld_mobile/core/api/api_client.dart';
import 'package:syntaxworld_mobile/core/providers.dart';
import 'package:syntaxworld_mobile/core/storage/token_store.dart';
import 'package:syntaxworld_mobile/features/auth/data/auth_repository.dart';
import 'package:syntaxworld_mobile/features/auth/domain/session.dart';
import 'package:syntaxworld_mobile/features/trainer/data/trainer_repository.dart';
import 'package:syntaxworld_mobile/features/trainer/domain/trainer_models.dart';
import 'package:syntaxworld_mobile/features/trainer/presentation/trainer_attendance_screens.dart';
import 'package:syntaxworld_mobile/l10n/strings.dart';

import 'helpers.dart';

// Shapes copied from the real API (trainer login on the test database)
final staffJson = {
  'id': 't1',
  'employeeCode': 'EMP-2026-91754',
  'fullName': 'Amit Verma (Trainer)',
  'staffType': 'trainer',
  'subjects': null,
  'joinedOn': null,
  'photoFileId': null,
  'email': 'trainer@demo.local',
  'phone': null,
  'status': 'active',
  'roles': ['Trainer'],
  'branches': [
    {'id': 'b1', 'code': 'KNP', 'name': 'Kanpur Civil Lines'},
  ],
  'courses': [
    {'id': 'c1', 'code': 'WEB', 'title': 'Full Stack Web Development'},
  ],
  'batches': [
    {'id': 'bt1', 'code': 'FS', 'name': 'Full Stack Morning', 'status': 'running'},
  ],
};

Map<String, Object?> summaryJson({Map<String, Object?>? session}) => {
  'date': '2026-11-21',
  'weekday': 'SAT',
  'totals': {
    'batches': 1,
    'students': 2,
    'todayClasses': 1,
    'pendingAttendance': session == null ? 1 : 0,
    'sessionsThisMonth': 3,
  },
  'batches': [
    {
      'id': 'bt1',
      'code': 'FS',
      'name': 'Full Stack Morning',
      'status': 'running',
      'startDate': '2026-11-01',
      'endDate': null,
      'schedule': {
        'days': ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'],
        'start': '07:00',
        'end': '09:00',
      },
      'branch': {'id': 'b1', 'code': 'KNP', 'name': 'Kanpur Civil Lines'},
      'courses': [
        {'id': 'c1', 'code': 'WEB', 'title': 'Full Stack Web Development'},
      ],
      'studentCount': 2,
      'today': {'scheduled': true, 'holiday': null, 'session': session},
    },
  ],
};

final rosterJson = [
  {
    'enrollmentId': 'e1',
    'enrolledOn': '2026-11-01',
    'id': 's1',
    'studentCode': 'STU-KNP-2026-00001',
    'fullName': 'Riya Sharma',
    'photoFileId': null,
  },
  {
    'enrollmentId': 'e2',
    'enrolledOn': '2026-11-01',
    'id': 's2',
    'studentCode': 'STU-KNP-2026-00002',
    'fullName': 'Kabir Khan',
    'photoFileId': null,
  },
];

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  group('trainer data parsing', () {
    test('staff profile', () {
      final p = StaffProfile.fromJson(staffJson);
      expect(p.employeeCode, 'EMP-2026-91754');
      expect(p.initials, 'AV'); // "(Trainer)" suffix ignored
      expect(p.branches.single.code, 'KNP');
      expect(p.courses.single.name, 'Full Stack Web Development');
    });

    test('dashboard summary: pending vs marked class', () {
      final pending = TrainerSummary.fromJson(summaryJson());
      expect(pending.pendingAttendance, 1);
      expect(pending.classesToday.single.today.marked, isFalse);
      expect(pending.classesToday.single.batch.schedule!.timeLabel, '7:00 AM – 9:00 AM');

      final marked = TrainerSummary.fromJson(
        summaryJson(session: {'id': 'ses1', 'present': 1, 'late': 0, 'absent': 1, 'excused': 0, 'total': 2}),
      );
      expect(marked.classesToday.single.today.sessionId, 'ses1');
      expect(marked.classesToday.single.today.counts!.absent, 1);
    });

    test('holiday is not a class day', () {
      final j = summaryJson();
      ((j['batches'] as List).first as Map)['today'] = {'scheduled': true, 'holiday': 'Diwali', 'session': null};
      expect(TrainerSummary.fromJson(j).classesToday.single.today.isClassDay, isFalse);
    });

    test('session detail and student attendance', () {
      final d = SessionDetail.fromJson({
        'id': 'ses1',
        'sessionDate': '2026-11-21',
        'startsAt': '07:00',
        'batch': {'id': 'bt1', 'code': 'FS', 'name': 'Full Stack Morning'},
        'takenBy': {'id': 't1', 'email': 'trainer@demo.local', 'phone': null},
        'records': [
          {'studentId': 's1', 'studentCode': 'STU-1', 'fullName': 'Riya Sharma', 'status': 'present'},
        ],
        'summary': {'present': 1, 'absent': 0, 'late': 0, 'excused': 0, 'total': 1, 'pct': 100},
      });
      expect(d.records.single.fullName, 'Riya Sharma');
      expect(d.counts.pct, 100);

      final a = StudentAttendanceView.fromJson({
        'summary': {'present': 0, 'absent': 0, 'late': 0, 'excused': 0, 'total': 0, 'pct': null},
        'byBatch': [],
        'recent': [],
      });
      expect(a.summary.started, isFalse);
      expect(a.summary.pct, isNull);
    });

    test('my day check-in', () {
      final d = MyDay.fromJson({'checkIn': '09:05', 'checkOut': null, 'late': true, 'verdict': 'ok'});
      expect(d.checkedIn, isTrue);
      expect(d.checkedOut, isFalse);
    });
  });

  test('check-in sends coordinates the API accepts (max 6 decimals, UTC time)', () async {
    Map? body;
    final adapter = FakeAdapter((o) {
      body = o.data as Map;
      return (
        status: 201,
        body: {
          'data': {'verdict': 'inside_fence'},
        },
      );
    });
    final repo = TrainerRepository(ApiClient(baseUrl: 'http://test', tokens: TokenStore(), adapter: adapter));
    final v = await repo.punch(checkOut: false, lat: 26.4498954321, lng: 80.3318745678, accuracyM: 12.7);
    expect(v, 'inside_fence');
    expect(body!['lat'], 26.449895);
    expect(body!['lng'], 80.331875);
    expect(body!['accuracyM'], 13);
    expect((body!['clientTime'] as String).endsWith('Z'), isTrue);

    await repo.punch(checkOut: true); // no location chosen: nothing sent but the time
    expect(body!.keys, ['clientTime']);
  });

  group('login type', () {
    test('sends loginAs and remembers it; session mode follows it', () async {
      final adapter = FakeAdapter((o) {
        if (o.path == '/auth/login') {
          expect((o.data as Map)['loginAs'], 'trainer');
          return (
            status: 200,
            body: {
              'data': {'accessToken': 'a' * 30, 'refreshToken': 'r' * 30},
            },
          );
        }
        return (
          status: 200,
          body: {
            'data': {
              'user': {'id': 't1', 'email': 't@x.test', 'phone': null},
              'institute': {'name': 'Syntax World'},
              'roles': [
                {'key': 'trainer'},
              ],
              'permissions': ['attendance.mark'],
            },
          },
        );
      });
      final tokens = TokenStore();
      final repo = AuthRepository(ApiClient(baseUrl: 'http://test', tokens: tokens, adapter: adapter));
      await repo.login(
        instituteSlug: 'sw',
        identifier: 't@x.test',
        password: 'Trainerpass2026',
        loginAs: AccountType.trainer,
      );
      expect(await tokens.loginAs, 'trainer');
      final s = await repo.me();
      expect(s.mode, AccountType.trainer);
      expect(s.asTrainer, isTrue);
      await repo.logout();
      expect(await tokens.loginAs, isNull);
    });

    test('wrong account type: backend 403, nothing stored', () async {
      final adapter = FakeAdapter(
        (o) => (
          status: 403,
          body: apiError('WRONG_ACCOUNT_TYPE', 'This is not a trainer account. Choose "Student" to log in.', 403),
        ),
      );
      final tokens = TokenStore();
      final repo = AuthRepository(ApiClient(baseUrl: 'http://test', tokens: tokens, adapter: adapter));
      await expectLater(
        repo.login(
          instituteSlug: 'sw',
          identifier: 's@x.test',
          password: 'Studentpass2026',
          loginAs: AccountType.trainer,
        ),
        throwsA(anything),
      );
      expect(await tokens.accessToken, isNull);
      expect(await tokens.loginAs, isNull);
    });
  });

  group('mark attendance', () {
    Widget screen(FakeAdapter adapter) => ProviderScope(
      overrides: [
        apiClientProvider.overrideWith(
          (ref) => ApiClient(baseUrl: 'http://test/api/v1', tokens: ref.watch(tokenStoreProvider), adapter: adapter),
        ),
      ],
      child: const MaterialApp(home: MarkAttendanceScreen(batchId: 'bt1')),
    );

    testWidgets('review then submit sends every student with the chosen status', (tester) async {
      Map? sent;
      final adapter = FakeAdapter((o) {
        if (o.path.endsWith('/batches/bt1/students')) return (status: 200, body: {'data': rosterJson});
        if (o.path.endsWith('/me/trainer/summary')) return (status: 200, body: {'data': summaryJson()});
        if (o.path.endsWith('/attendance/sessions') && o.method == 'POST') {
          sent = o.data as Map;
          return (
            status: 201,
            body: {
              'data': {'id': 'ses-new'},
            },
          );
        }
        return (status: 404, body: null);
      });
      await tester.pumpWidget(screen(adapter));
      await tester.pumpAndSettle();
      expect(find.text('Riya Sharma'), findsOneWidget);
      expect(find.text('Kabir Khan'), findsOneWidget);

      // Kabir absent (everyone starts present)
      await tester.tap(find.descendant(of: find.byKey(const Key('att-s2')), matching: find.text(S.absent)));
      await tester.pumpAndSettle();
      await tester.tap(find.text(S.reviewAndSubmit));
      await tester.pumpAndSettle();
      expect(find.text(S.reviewTitle), findsOneWidget);
      expect(find.textContaining('Present: 1, Late: 0, Absent: 1'), findsOneWidget);
      expect(sent, isNull); // nothing sent before confirming

      await tester.tap(find.text(S.submit));
      await tester.pumpAndSettle();
      expect(sent!['batchId'], 'bt1');
      expect(sent!['records'], [
        {'studentId': 's1', 'status': 'present'},
        {'studentId': 's2', 'status': 'absent'},
      ]);
    });

    testWidgets('duplicate submission shows a clear message', (tester) async {
      final adapter = FakeAdapter((o) {
        if (o.path.endsWith('/batches/bt1/students')) return (status: 200, body: {'data': rosterJson});
        if (o.path.endsWith('/me/trainer/summary')) return (status: 200, body: {'data': summaryJson()});
        if (o.path.endsWith('/attendance/sessions')) {
          return (status: 409, body: apiError('SESSION_EXISTS', 'Attendance already marked', 409));
        }
        return (status: 404, body: null);
      });
      await tester.pumpWidget(screen(adapter));
      await tester.pumpAndSettle();
      await tester.tap(find.text(S.reviewAndSubmit));
      await tester.pumpAndSettle();
      await tester.tap(find.text(S.submit));
      await tester.pumpAndSettle();
      expect(find.text(S.alreadySubmitted), findsOneWidget);
    });
  });
}
