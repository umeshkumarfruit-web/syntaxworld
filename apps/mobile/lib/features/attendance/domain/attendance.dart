import '../../../core/api/api_x.dart';
import '../../../shared/models/ref.dart';

class AttendanceCounts {
  const AttendanceCounts({
    required this.present,
    required this.absent,
    required this.late,
    required this.excused,
    required this.total,
    required this.pct,
  });

  final int present;
  final int absent;
  final int late;
  final int excused;
  final int total;

  /// null when no class has been recorded yet (never shown as 0%)
  final double? pct;

  bool get started => total > 0;

  factory AttendanceCounts.fromJson(Json j) => AttendanceCounts(
    present: (j['present'] ?? 0) as int,
    absent: (j['absent'] ?? 0) as int,
    late: (j['late'] ?? 0) as int,
    excused: (j['excused'] ?? 0) as int,
    total: (j['total'] ?? 0) as int,
    pct: (j['pct'] as num?)?.toDouble(),
  );
}

class AttendanceRecord {
  const AttendanceRecord({
    required this.sessionId,
    required this.date,
    required this.startsAt,
    required this.batch,
    required this.status,
    required this.pendingCorrection,
  });

  final String sessionId;
  final String date;
  final String startsAt;
  final NamedRef batch;
  final String status;
  final String? pendingCorrection;

  factory AttendanceRecord.fromJson(Json j) => AttendanceRecord(
    sessionId: j['sessionId'] as String,
    date: j['date'] as String,
    startsAt: j['startsAt'] as String,
    batch: NamedRef.fromJson(j['batch'] as Json),
    status: j['status'] as String,
    pendingCorrection: j['pendingCorrection'] as String?,
  );
}

class BatchAttendance {
  const BatchAttendance({required this.batch, required this.counts});

  final NamedRef batch;
  final AttendanceCounts counts;
}

/// `GET /me/attendance?from&to`
class MyAttendance {
  const MyAttendance({
    required this.overall,
    required this.period,
    required this.from,
    required this.to,
    required this.byBatch,
    required this.records,
    required this.correctionWindowDays,
    this.calendar = const {},
  });

  /// date -> timetable wala din (sirf jin din class thi). Na ho = us din class nahi.
  final Map<String, ClassDay> calendar;

  final AttendanceCounts overall;
  final AttendanceCounts period;
  final String from;
  final String to;
  final List<BatchAttendance> byBatch;
  final List<AttendanceRecord> records;
  final int correctionWindowDays;

  /// date -> records of that day (calendar)
  Map<String, List<AttendanceRecord>> get byDate {
    final m = <String, List<AttendanceRecord>>{};
    for (final r in records) {
      (m[r.date] ??= []).add(r);
    }
    return m;
  }

  factory MyAttendance.fromJson(Json j) {
    final period = j['period'] as Json;
    return MyAttendance(
      overall: AttendanceCounts.fromJson(j['overall'] as Json),
      period: AttendanceCounts.fromJson(period),
      from: period['from'] as String,
      to: period['to'] as String,
      byBatch: [
        for (final b in j['byBatch'] as List)
          BatchAttendance(batch: NamedRef.fromJson((b as Json)['batch'] as Json), counts: AttendanceCounts.fromJson(b)),
      ],
      records: [for (final r in j['records'] as List) AttendanceRecord.fromJson(r as Json)],
      correctionWindowDays: (j['correctionWindowDays'] ?? 30) as int,
      calendar: {
        for (final c in (j['calendar'] as List? ?? const []))
          (c as Json)['date'] as String: ClassDay(
            batches: [for (final b in (c['batches'] as List? ?? const [])) b as String],
            holiday: c['holiday'] as String?,
          ),
      },
    );
  }
}

class CorrectionRequest {
  const CorrectionRequest({
    required this.id,
    required this.status,
    required this.currentStatus,
    required this.requestedStatus,
    required this.reason,
    required this.decisionNote,
    required this.createdAt,
    required this.date,
    required this.batchName,
  });

  final String id;
  final String status;
  final String currentStatus;
  final String requestedStatus;
  final String reason;
  final String? decisionNote;
  final DateTime createdAt;
  final String date;
  final String batchName;

  factory CorrectionRequest.fromJson(Json j) {
    final s = j['session'] as Json;
    return CorrectionRequest(
      id: j['id'] as String,
      status: j['status'] as String,
      currentStatus: j['currentStatus'] as String,
      requestedStatus: j['requestedStatus'] as String,
      reason: j['reason'] as String,
      decisionNote: j['decisionNote'] as String?,
      createdAt: DateTime.parse(j['createdAt'] as String),
      date: s['date'] as String,
      batchName: ((s['batch'] as Json)['name'] ?? '') as String,
    );
  }
}

/// One of today's classes for self check-in (`GET /me/attendance/today`)
class TodayCheckIn {
  const TodayCheckIn({
    required this.batchId,
    required this.batchName,
    required this.branchName,
    required this.start,
    required this.end,
    required this.opensAt,
    required this.holiday,
    required this.window,
    required this.canCheckIn,
    required this.branchLocationSet,
    required this.status,
    required this.selfCheckIn,
  });

  final String batchId;
  final String batchName;
  final String branchName;
  final String? start;
  final String? end;
  final String? opensAt;
  final String? holiday;

  /// not_open | open | closed
  final String window;
  final bool canCheckIn;
  final bool branchLocationSet;

  /// Today's status if already marked (by self check-in or by the trainer)
  final String? status;
  final bool selfCheckIn;

  factory TodayCheckIn.fromJson(Json j) {
    final r = j['record'] as Json?;
    return TodayCheckIn(
      batchId: (j['batch'] as Json)['id'] as String,
      batchName: ((j['batch'] as Json)['name'] ?? '') as String,
      branchName: ((j['branch'] as Json?)?['name'] ?? '') as String,
      start: j['start'] as String?,
      end: j['end'] as String?,
      opensAt: j['opensAt'] as String?,
      holiday: j['holiday'] as String?,
      window: (j['window'] ?? 'open') as String,
      canCheckIn: (j['canCheckIn'] ?? false) as bool,
      branchLocationSet: (j['branchLocationSet'] ?? false) as bool,
      status: r?['status'] as String?,
      selfCheckIn: r?['source'] == 'self_checkin',
    );
  }
}

/// Batch timetable mein class wala din (holiday ho sakta hai)
class ClassDay {
  const ClassDay({required this.batches, this.holiday});

  final List<String> batches;
  final String? holiday;
}
