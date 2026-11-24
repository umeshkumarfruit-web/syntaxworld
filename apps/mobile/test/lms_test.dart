import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:syntaxworld_mobile/core/api/api_client.dart';
import 'package:syntaxworld_mobile/core/api/api_x.dart';
import 'package:syntaxworld_mobile/core/storage/token_store.dart';
import 'package:syntaxworld_mobile/features/lms/data/lms_repository.dart';
import 'package:syntaxworld_mobile/features/lms/presentation/lecture_screens.dart';
import 'package:syntaxworld_mobile/features/lms/presentation/lms_widgets.dart';
import 'package:syntaxworld_mobile/features/lms/presentation/student_lms_screens.dart';
import 'package:syntaxworld_mobile/features/lms/presentation/trainer_lms_screens.dart';
import 'package:syntaxworld_mobile/l10n/lms_strings.dart';

import 'helpers.dart';

Widget app(FakeAdapter adapter, Widget home) => ProviderScope(
  overrides: [
    lmsRepositoryProvider.overrideWith(
      (ref) => LmsRepository(
        ApiClient(baseUrl: 'http://test/api/v1', tokens: TokenStore(), adapter: adapter),
        'http://test',
      ),
    ),
  ],
  child: MaterialApp(home: home),
);

final dashboardJson = {
  'overallPercent': 50,
  'completedLessons': 2,
  'totalLessons': 4,
  'courses': [
    {
      'id': 'c1',
      'title': 'Full Stack Web Development',
      'progressPercent': 50,
      'completedLessons': 2,
      'totalLessons': 4,
      'completedAt': null,
    },
  ],
  'upcomingTests': [],
  'pendingAssignments': [
    {'id': 'a1', 'title': 'Build a landing page', 'dueAt': '2026-12-01T10:00:00.000Z'},
  ],
  'recentResults': [],
  'recentFeedback': [],
};

Map<String, Object?> attemptJson() => {
  'attemptId': 'at1',
  'title': 'HTML Basics Test',
  'finished': false,
  'remainingSec': 600,
  'questions': [
    {
      'id': 'q1',
      'qtype': 'mcq_single',
      'body': 'Which tag makes a link?',
      'marks': '1',
      'answer': null,
      'options': [
        {'id': 'o1', 'body': '<a>'},
        {'id': 'o2', 'body': '<p>'},
      ],
    },
  ],
};

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  void tall(WidgetTester t) {
    t.view.physicalSize = const Size(1080, 4000);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
  }

  test('English validator matches the backend rule', () {
    expect(englishField('Hello world'), isNull);
    expect(englishField('', requiredField: true), L.required);
    expect(englishField(String.fromCharCodes([0x0928, 0x092e])), L.englishOnly);
  });

  testWidgets('My Learning shows progress, courses and pending work', (tester) async {
    tall(tester);
    final adapter = FakeAdapter((o) {
      if (o.path.endsWith('/lms/student/dashboard')) return (status: 200, body: {'data': dashboardJson});
      return (status: 404, body: null);
    });
    await tester.pumpWidget(app(adapter, const MyLearningScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Full Stack Web Development'), findsOneWidget);
    expect(find.text(L.lessonsDone(2, 4)), findsWidgets);
    expect(find.text('Build a landing page'), findsOneWidget);
  });

  testWidgets('attempt: server timer shown, answer saved, submit asks to confirm', (tester) async {
    tall(tester);
    final calls = <String>[];
    final adapter = FakeAdapter((o) {
      calls.add('${o.method} ${o.path}');
      if (o.path.endsWith('/lms/student/attempts/at1') && o.method == 'GET') {
        return (status: 200, body: {'data': attemptJson()});
      }
      if (o.path.endsWith('/answers')) {
        return (
          status: 200,
          body: {
            'data': {'saved': true},
          },
        );
      }
      if (o.path.endsWith('/submit')) {
        return (
          status: 201,
          body: {
            'data': {'status': 'submitted'},
          },
        );
      }
      return (status: 404, body: null);
    });
    await tester.pumpWidget(app(adapter, const AttemptScreen(attemptId: 'at1')));
    await tester.pump(const Duration(milliseconds: 50));
    await tester.pump();
    expect(find.text('Which tag makes a link?'), findsOneWidget);
    expect(find.textContaining('Time left 10:00'), findsOneWidget);

    await tester.tap(find.text('<a>'));
    await tester.pump(const Duration(milliseconds: 50));
    expect(adapter.calls.where((c) => c.path.endsWith('/answers')).single.data, {
      'questionId': 'q1',
      'selectedOptionIds': ['o1'],
    });

    await tester.ensureVisible(find.text(L.submit));
    await tester.tap(find.text(L.submit));
    await tester.pump(const Duration(milliseconds: 50));
    expect(find.text(L.submitConfirmTitle), findsOneWidget);
    expect(calls.any((c) => c.endsWith('/submit')), isFalse); // nothing sent before confirming
    // the timer keeps the tree busy; dispose explicitly
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('question form sends options with the correct answer marked', (tester) async {
    tall(tester);
    Map? sent;
    final adapter = FakeAdapter((o) {
      if (o.path.endsWith('/lms/questions') && o.method == 'POST') {
        sent = o.data as Map;
        return (
          status: 201,
          body: {
            'data': {'id': 'q9'},
          },
        );
      }
      return (status: 404, body: null);
    });
    await tester.pumpWidget(app(adapter, const QuestionFormScreen(courseId: 'c1')));
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextFormField, L.questionText), 'What does CSS stand for?');
    await tester.enterText(find.widgetWithText(TextFormField, L.optionN(1)), 'Cascading Style Sheets');
    await tester.enterText(find.widgetWithText(TextFormField, L.optionN(2)), 'Computer Style Sheets');
    await tester.ensureVisible(find.text(L.save));
    await tester.tap(find.text(L.save));
    await tester.pumpAndSettle();
    expect(sent!['qtype'], 'mcq_single');
    expect(sent!['options'], [
      {'body': 'Cascading Style Sheets', 'isCorrect': true},
      {'body': 'Computer Style Sheets', 'isCorrect': false},
    ]);
  });

  testWidgets('student classes: upcoming and past lectures, recording can be watched', (tester) async {
    tall(tester);
    Json lecture(String id, String title, Duration offset, {bool rec = false}) => {
      'id': id,
      'batchId': 'b1',
      'batch': {'code': 'WD1', 'name': 'Web batch'},
      'title': title,
      'scheduledAt': DateTime.now().add(offset).toUtc().toIso8601String(),
      'durationMin': 60,
      'trainer': {'id': 't1', 'fullName': 'Test Trainer'},
      'recording': rec ? {'materialId': 'm1', 'title': 'Recording: $title', 'hasFile': true, 'published': true} : null,
    };
    final adapter = FakeAdapter((o) {
      if (o.path.endsWith('/lms/student/lectures')) {
        return (
          status: 200,
          body: {
            'data': [
              lecture('l2', 'CSS Grid', const Duration(days: 1)),
              lecture('l1', 'HTML Forms', const Duration(days: -1), rec: true),
            ],
          },
        );
      }
      return (status: 404, body: null);
    });
    await tester.pumpWidget(app(adapter, const StudentLecturesScreen()));
    await tester.pumpAndSettle();
    expect(find.text(L.upcoming), findsOneWidget);
    expect(find.text(L.past), findsOneWidget);
    expect(find.text('CSS Grid'), findsOneWidget);
    expect(find.text('HTML Forms'), findsOneWidget);
    expect(find.text(L.watchRecording), findsOneWidget);
  });

  test('schedule lecture sends batch, title, UTC time and duration', () async {
    final adapter = FakeAdapter(
      (o) => (
        status: 201,
        body: {
          'data': <String, dynamic>{'id': 'l1'},
        },
      ),
    );
    final repo = LmsRepository(
      ApiClient(baseUrl: 'http://test/api/v1', tokens: TokenStore(), adapter: adapter),
      'http://test',
    );
    final at = DateTime(2026, 12, 1, 10, 30);
    await repo.createLecture(batchId: 'b1', title: 'HTML Forms', scheduledAt: at, durationMin: 60);
    final sent = adapter.calls.single;
    expect(sent.path, endsWith('/lms/lectures'));
    expect(sent.data, {
      'batchId': 'b1',
      'title': 'HTML Forms',
      'scheduledAt': at.toUtc().toIso8601String(),
      'durationMin': 60,
    });
  });
}
