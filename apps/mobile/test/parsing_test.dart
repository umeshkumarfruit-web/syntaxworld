import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:syntaxworld_mobile/core/errors/api_error.dart';
import 'package:syntaxworld_mobile/core/utils/money.dart';
import 'package:syntaxworld_mobile/features/attendance/domain/attendance.dart';
import 'package:syntaxworld_mobile/features/batches/domain/batch.dart';
import 'package:syntaxworld_mobile/features/courses/domain/course.dart';
import 'package:syntaxworld_mobile/features/profile/domain/profile.dart';
import 'package:syntaxworld_mobile/features/student_fees/domain/fee_models.dart';

// Shapes copied from real backend responses (GET /me/profile, /me/fees, /me/attendance, /batches/:id)
final profileJson = {
  'id': 'u1',
  'studentCode': 'STU-KNP-2026-00006',
  'fullName': 'Aarav Sharma',
  'email': 'aarav@demo.local',
  'phone': '+919739105047',
  'dob': '2006-08-21',
  'gender': 'male',
  'address': '12 Mall Road, Kanpur',
  'photoFileId': null,
  'homeBranch': {'id': 'b1', 'code': 'KNP', 'name': 'Kanpur Civil Lines'},
  'batches': [
    {'id': 'bt1', 'code': 'FS-7DFB', 'name': 'Full Stack Morning'},
  ],
  'guardians': [
    {'id': 'g1', 'name': 'Sunil Sharma', 'phone': '+919839012345', 'relation': 'father', 'isPrimary': true},
  ],
};

final feesJson = {
  'totalBalance': '16000.00',
  'accounts': [
    {
      'id': 'fa1',
      'status': 'open',
      'feePlan': {'id': 'p1', 'name': '3 EMI'},
      'batch': {'id': 'bt1', 'code': 'FS-7DFB', 'name': 'Full Stack Morning'},
      'grossAmount': '24000.00',
      'discountAmount': '0.00',
      'netAmount': '24000.00',
      'paidAmount': '8000.00',
      'balanceAmount': '16000.00',
      'installments': [
        {
          'seq': 1,
          'dueDate': '2026-11-21',
          'amountDue': '8000.00',
          'amountPaid': '8000.00',
          'remaining': '0.00',
          'status': 'paid',
          'daysOverdue': 0,
        },
        {
          'seq': 2,
          'dueDate': '2026-12-21',
          'amountDue': '8000.00',
          'amountPaid': '0.00',
          'remaining': '8000.00',
          'status': 'pending',
          'daysOverdue': 0,
        },
      ],
      'payments': [
        {
          'id': 'pay1',
          'amount': '8000.00',
          'mode': 'upi',
          'status': 'success',
          'receivedAt': '2026-11-21T10:30:53.437Z',
          'upiReference': 'UPI123',
          'receiptNo': 'RCP-KNP-2026-00004',
        },
      ],
    },
  ],
};

void main() {
  test('dashboard: profile parsing', () {
    final p = StudentProfile.fromJson(profileJson);
    expect(p.studentCode, 'STU-KNP-2026-00006');
    expect(p.homeBranch.code, 'KNP');
    expect(p.isEnrolled, isTrue);
    expect(p.primaryGuardian!.name, 'Sunil Sharma');
    expect(p.initials, 'AS');
  });

  test('fee data parsing keeps exact money and finds next installment', () {
    final f = MyFees.fromJson(feesJson);
    expect(f.totalPayablePaise, 2400000);
    expect(f.totalPaidPaise, 800000);
    expect(paiseToAmount(f.totalPayablePaise), '24000.00');
    expect(f.nextDue!.inst.seq, 2);
    final pay = f.allPayments.single;
    expect(pay.hasReceipt, isTrue);
    expect(pay.reference, 'UPI123');
    expect(pay.modeLabel, 'UPI');
    expect(f.accounts.single.feePlanName, '3 EMI');
    expect(f.accounts.single.hasDiscount, isFalse);
  });

  test('attendance parsing: pct null before first class (never fake 0%)', () {
    final empty = MyAttendance.fromJson({
      'overall': {'present': 0, 'absent': 0, 'late': 0, 'excused': 0, 'total': 0, 'pct': null},
      'period': {
        'from': '2026-11-01',
        'to': '2026-11-21',
        'present': 0,
        'absent': 0,
        'late': 0,
        'excused': 0,
        'total': 0,
        'pct': null,
      },
      'byBatch': [],
      'records': [],
      'correctionWindowDays': 30,
    });
    expect(empty.overall.started, isFalse);
    expect(empty.overall.pct, isNull);

    final a = MyAttendance.fromJson({
      'overall': {'present': 7, 'absent': 2, 'late': 1, 'excused': 0, 'total': 10, 'pct': 80},
      'period': {
        'from': '2026-11-01',
        'to': '2026-11-21',
        'present': 1,
        'absent': 1,
        'late': 0,
        'excused': 0,
        'total': 2,
        'pct': 50,
      },
      'byBatch': [
        {
          'batch': {'id': 'bt1', 'code': 'FS', 'name': 'Full Stack Morning'},
          'present': 7,
          'absent': 2,
          'late': 1,
          'excused': 0,
          'total': 10,
          'pct': 80,
        },
      ],
      'records': [
        {
          'sessionId': 's1',
          'date': '2026-11-20',
          'startsAt': '07:00',
          'batch': {'id': 'bt1', 'code': 'FS', 'name': 'FSM'},
          'status': 'present',
          'pendingCorrection': null,
        },
        {
          'sessionId': 's2',
          'date': '2026-11-18',
          'startsAt': '07:00',
          'batch': {'id': 'bt1', 'code': 'FS', 'name': 'FSM'},
          'status': 'absent',
          'pendingCorrection': 'present',
        },
      ],
    });
    expect(a.overall.pct, 80);
    expect(a.byBatch.single.counts.total, 10);
    expect(a.byDate.keys, containsAll(['2026-11-20', '2026-11-18']));
    expect(a.records[1].pendingCorrection, 'present');
  });

  test('course list parsing', () {
    final c = Course.fromJson({
      'id': 'c1',
      'code': 'WEB',
      'title': 'Full Stack Web Development',
      'description': null,
      'baseFee': '24000.00',
      'durationDays': 180,
      'status': 'published',
      'thumbnailId': null,
      'modules': [
        {'id': 'm2', 'title': 'React', 'position': 2},
        {'id': 'm1', 'title': 'HTML', 'position': 1},
      ],
    });
    expect(c.durationLabel, '6 months');
    expect(c.modules.first.title, 'HTML');
  });

  group('timetable from batch schedule', () {
    Batch batch({List<String> days = const ['MON', 'WED'], String status = 'running', String? end}) => Batch.fromJson({
      'id': 'bt1',
      'code': 'FS',
      'name': 'Full Stack Morning',
      'startDate': '2026-11-01',
      'endDate': end,
      'status': status,
      'schedule': {'days': days, 'start': '07:00', 'end': '09:00'},
      'branch': {'id': 'b1', 'code': 'KNP', 'name': 'Kanpur'},
      'courses': [
        {'id': 'c1', 'code': 'WEB', 'title': 'Full Stack Web Development'},
      ],
      'trainers': [
        {'fullName': 'Amit Verma'},
      ],
    });

    test('only scheduled days, holidays marked cancelled', () {
      final monday = DateTime(2026, 11, 23); // Monday
      final slots = upcomingClasses(
        [batch()],
        [const Holiday(date: '2026-11-25', title: 'Annual day', branchName: null)],
        monday,
        days: 7,
      );
      expect(slots.map((s) => s.day.weekday), [DateTime.monday, DateTime.wednesday]);
      expect(slots[1].cancelled, isTrue);
      expect(batch().courses.single.name, 'Full Stack Web Development');
      expect(batch().trainers, ['Amit Verma']);
    });

    test('next class skips finished classes and holidays', () {
      final b = batch(days: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
      final from = DateTime(2026, 11, 23);
      final slots = upcomingClasses(
        [b],
        [const Holiday(date: '2026-11-24', title: 'Holiday', branchName: null)],
        from,
        days: 3,
      );
      final next = nextClass(slots, DateTime(2026, 11, 23, 10)); // after Monday's class ended
      expect(next!.day, DateTime(2026, 11, 25)); // Tue is a holiday
    });

    test('completed / ended batches produce no classes', () {
      expect(upcomingClasses([batch(status: 'completed')], const [], DateTime(2026, 11, 23)), isEmpty);
      expect(upcomingClasses([batch(end: '2026-11-22')], const [], DateTime(2026, 11, 23)), isEmpty);
    });
  });

  group('error handling', () {
    DioException http(int status, Object? data) => DioException(
      requestOptions: RequestOptions(path: '/x'),
      response: Response(
        requestOptions: RequestOptions(path: '/x'),
        statusCode: status,
        data: data,
      ),
    );

    test('backend error envelope', () {
      final e = ApiError.from(
        http(401, {
          'error': {'code': 'INVALID_CREDENTIALS', 'message': 'Invalid'},
        }),
      );
      expect(e.status, 401);
      expect(e.friendly, contains('Incorrect email/phone or password'));
    });

    test('rate limit and network', () {
      expect(ApiError.from(http(429, null)).friendly, contains('Too many attempts'));
      final net = ApiError.from(
        DioException(
          requestOptions: RequestOptions(path: '/x'),
          type: DioExceptionType.connectionError,
        ),
      );
      expect(net.isNetwork, isTrue);
      expect(net.friendly, contains('Cannot reach the server'));
    });

    test('forbidden (student calling a staff API)', () {
      final e = ApiError.from(
        http(403, {
          'error': {'code': 'FORBIDDEN', 'message': 'Forbidden'},
        }),
      );
      expect(e.isForbidden, isTrue);
      expect(e.friendly, 'You do not have access to this.');
    });
  });
}
