import '../../../core/api/api_x.dart';
import '../../../shared/models/ref.dart';
import '../../attendance/domain/attendance.dart';
import '../../batches/domain/batch.dart';

/// `GET /me/staff-profile` (own data; no salary or HR fields)
class StaffProfile {
  const StaffProfile({
    required this.id,
    required this.employeeCode,
    required this.fullName,
    required this.email,
    required this.phone,
    required this.status,
    required this.photoFileId,
    required this.subjects,
    required this.joinedOn,
    required this.roles,
    required this.branches,
    required this.courses,
    required this.batches,
  });

  final String id;
  final String employeeCode;
  final String fullName;
  final String? email;
  final String? phone;
  final String status;
  final String? photoFileId;
  final String? subjects;
  final String? joinedOn;
  final List<String> roles;
  final List<NamedRef> branches;
  final List<NamedRef> courses;
  final List<NamedRef> batches;

  String get initials {
    final p = fullName.replaceAll(RegExp(r'\(.*?\)'), '').trim().split(RegExp(r'\s+')).where((x) => x.isNotEmpty);
    if (p.isEmpty) return '?';
    return (p.first[0] + (p.length > 1 ? p.last[0] : '')).toUpperCase();
  }

  factory StaffProfile.fromJson(Json j) => StaffProfile(
    id: j['id'] as String,
    employeeCode: j['employeeCode'] as String,
    fullName: j['fullName'] as String,
    email: j['email'] as String?,
    phone: j['phone'] as String?,
    status: (j['status'] ?? 'active') as String,
    photoFileId: j['photoFileId'] as String?,
    subjects: j['subjects'] as String?,
    joinedOn: j['joinedOn'] as String?,
    roles: [for (final r in (j['roles'] as List? ?? const [])) r as String],
    branches: [for (final b in (j['branches'] as List? ?? const [])) NamedRef.fromJson(b as Json)],
    courses: [for (final c in (j['courses'] as List? ?? const [])) NamedRef.fromJson(c as Json)],
    batches: [for (final b in (j['batches'] as List? ?? const [])) NamedRef.fromJson(b as Json)],
  );
}

/// Today's state of one assigned batch (from `/me/trainer/summary`)
class TodayClass {
  const TodayClass({
    required this.scheduled,
    required this.holiday,
    required this.sessionId,
    required this.counts,
    required this.trainerMarked,
    required this.selfCheckIns,
  });

  final bool scheduled;
  final String? holiday;
  final String? sessionId;
  final AttendanceCounts? counts;

  /// false = only students' own branch check-ins so far; the trainer still marks the rest
  final bool trainerMarked;

  /// studentId -> status, for students who checked in at the branch from the app
  final Map<String, String> selfCheckIns;

  bool get isClassDay => scheduled && holiday == null;
  bool get marked => sessionId != null && trainerMarked;

  factory TodayClass.fromJson(Json j) {
    final s = j['session'] as Json?;
    return TodayClass(
      scheduled: (j['scheduled'] ?? false) as bool,
      holiday: j['holiday'] as String?,
      sessionId: s?['id'] as String?,
      counts: s == null ? null : AttendanceCounts.fromJson(s),
      trainerMarked: (s?['marked'] ?? true) as bool,
      selfCheckIns: {
        for (final c in (s?['selfCheckIns'] as List? ?? const []))
          (c as Json)['studentId'] as String: c['status'] as String,
      },
    );
  }
}

class TrainerBatch {
  const TrainerBatch({required this.batch, required this.studentCount, required this.today});

  final Batch batch;
  final int studentCount;
  final TodayClass today;

  factory TrainerBatch.fromJson(Json j) => TrainerBatch(
    batch: Batch.fromJson(j),
    studentCount: (j['studentCount'] ?? 0) as int,
    today: TodayClass.fromJson((j['today'] ?? const <String, dynamic>{}) as Json),
  );
}

/// `GET /me/trainer/summary`
class TrainerSummary {
  const TrainerSummary({
    required this.date,
    required this.batches,
    required this.totalBatches,
    required this.totalStudents,
    required this.todayClasses,
    required this.pendingAttendance,
    required this.sessionsThisMonth,
  });

  final String date;
  final List<TrainerBatch> batches;
  final int totalBatches;
  final int totalStudents;
  final int todayClasses;
  final int pendingAttendance;
  final int sessionsThisMonth;

  List<TrainerBatch> get classesToday => batches.where((b) => b.today.scheduled).toList();

  factory TrainerSummary.fromJson(Json j) {
    final t = j['totals'] as Json;
    return TrainerSummary(
      date: j['date'] as String,
      batches: [for (final b in j['batches'] as List) TrainerBatch.fromJson(b as Json)],
      totalBatches: t['batches'] as int,
      totalStudents: t['students'] as int,
      todayClasses: t['todayClasses'] as int,
      pendingAttendance: t['pendingAttendance'] as int,
      sessionsThisMonth: (t['sessionsThisMonth'] ?? 0) as int,
    );
  }
}

/// `GET /batches/:id/students` (trainer view: no phone)
class RosterStudent {
  const RosterStudent({required this.id, required this.studentCode, required this.fullName, required this.enrolledOn});

  final String id;
  final String studentCode;
  final String fullName;
  final String? enrolledOn;

  factory RosterStudent.fromJson(Json j) => RosterStudent(
    id: j['id'] as String,
    studentCode: j['studentCode'] as String,
    fullName: j['fullName'] as String,
    enrolledOn: j['enrolledOn'] as String?,
  );
}

/// `GET /students` and `/students/:id` (trainer view: no phone, address or guardians)
class StudentBrief {
  const StudentBrief({
    required this.id,
    required this.studentCode,
    required this.fullName,
    required this.homeBranch,
    required this.batches,
  });

  final String id;
  final String studentCode;
  final String fullName;
  final NamedRef? homeBranch;
  final List<NamedRef> batches;

  String get initials {
    final p = fullName.trim().split(RegExp(r'\s+')).where((x) => x.isNotEmpty);
    if (p.isEmpty) return '?';
    return (p.first[0] + (p.length > 1 ? p.last[0] : '')).toUpperCase();
  }

  factory StudentBrief.fromJson(Json j) => StudentBrief(
    id: j['id'] as String,
    studentCode: j['studentCode'] as String,
    fullName: j['fullName'] as String,
    homeBranch: NamedRef.maybe(j['homeBranch']),
    batches: [for (final b in (j['batches'] as List? ?? const [])) NamedRef.fromJson(b as Json)],
  );
}

class StudentClassRecord {
  const StudentClassRecord({required this.date, required this.startsAt, required this.batch, required this.status});

  final String date;
  final String startsAt;
  final NamedRef batch;
  final String status;

  factory StudentClassRecord.fromJson(Json j) => StudentClassRecord(
    date: j['date'] as String,
    startsAt: (j['startsAt'] ?? '') as String,
    batch: NamedRef.fromJson(j['batch'] as Json),
    status: j['status'] as String,
  );
}

/// `GET /attendance/students/:id`
class StudentAttendanceView {
  const StudentAttendanceView({required this.summary, required this.byBatch, required this.recent});

  final AttendanceCounts summary;
  final List<(NamedRef, AttendanceCounts)> byBatch;
  final List<StudentClassRecord> recent;

  factory StudentAttendanceView.fromJson(Json j) => StudentAttendanceView(
    summary: AttendanceCounts.fromJson(j['summary'] as Json),
    byBatch: [
      for (final b in (j['byBatch'] as List? ?? const []))
        (NamedRef.fromJson((b as Json)['batch'] as Json), AttendanceCounts.fromJson(b)),
    ],
    recent: [for (final r in (j['recent'] as List? ?? const [])) StudentClassRecord.fromJson(r as Json)],
  );
}

/// `GET /attendance/sessions` list item
class SessionItem {
  const SessionItem({
    required this.id,
    required this.date,
    required this.startsAt,
    required this.batch,
    required this.counts,
  });

  final String id;
  final String date;
  final String startsAt;
  final NamedRef batch;
  final AttendanceCounts counts;

  factory SessionItem.fromJson(Json j) => SessionItem(
    id: j['id'] as String,
    date: j['sessionDate'] as String,
    startsAt: (j['startsAt'] ?? '') as String,
    batch: NamedRef.fromJson(j['batch'] as Json),
    counts: AttendanceCounts.fromJson((j['summary'] ?? const <String, dynamic>{}) as Json),
  );
}

class SessionRecord {
  const SessionRecord({
    required this.studentId,
    required this.studentCode,
    required this.fullName,
    required this.status,
    this.selfCheckIn = false,
  });

  final String studentId;
  final String studentCode;
  final String fullName;
  final String status;

  /// Student checked in at the branch from the app (not marked by the trainer)
  final bool selfCheckIn;

  factory SessionRecord.fromJson(Json j) => SessionRecord(
    studentId: j['studentId'] as String,
    studentCode: (j['studentCode'] ?? '') as String,
    fullName: j['fullName'] as String,
    status: j['status'] as String,
    selfCheckIn: j['source'] == 'self_checkin',
  );
}

/// `GET /attendance/sessions/:id`
class SessionDetail {
  const SessionDetail({
    required this.id,
    required this.date,
    required this.startsAt,
    required this.batch,
    required this.takenBy,
    required this.records,
    required this.counts,
  });

  final String id;
  final String date;
  final String startsAt;
  final NamedRef batch;
  final String? takenBy;
  final List<SessionRecord> records;
  final AttendanceCounts counts;

  factory SessionDetail.fromJson(Json j) => SessionDetail(
    id: j['id'] as String,
    date: j['sessionDate'] as String,
    startsAt: (j['startsAt'] ?? '') as String,
    batch: NamedRef.fromJson(j['batch'] as Json),
    takenBy: ((j['takenBy'] as Json?)?['email'] ?? (j['takenBy'] as Json?)?['phone']) as String?,
    records: [for (final r in (j['records'] as List? ?? const [])) SessionRecord.fromJson(r as Json)],
    counts: AttendanceCounts.fromJson((j['summary'] ?? const <String, dynamic>{}) as Json),
  );
}

/// `GET /attendance/me/today` (trainer's own check-in; null data = not checked in)
class MyDay {
  const MyDay({required this.checkIn, required this.checkOut, required this.late, required this.verdict});

  final String? checkIn;
  final String? checkOut;
  final bool late;
  final String? verdict;

  bool get checkedIn => checkIn != null;
  bool get checkedOut => checkOut != null;

  factory MyDay.fromJson(Json j) => MyDay(
    checkIn: j['checkIn'] as String?,
    checkOut: j['checkOut'] as String?,
    late: (j['late'] ?? false) as bool,
    verdict: j['verdict'] as String?,
  );
}

/// Draft for marking attendance (local only until submitted)
const attendanceStatuses = ['present', 'late', 'absent', 'excused'];
