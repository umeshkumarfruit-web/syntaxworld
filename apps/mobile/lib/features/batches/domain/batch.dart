import '../../../core/api/api_x.dart';
import '../../../core/utils/dates.dart';
import '../../../shared/models/ref.dart';

const _weekdayKeys = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const weekdayNames = {
  'MON': 'Monday',
  'TUE': 'Tuesday',
  'WED': 'Wednesday',
  'THU': 'Thursday',
  'FRI': 'Friday',
  'SAT': 'Saturday',
  'SUN': 'Sunday',
};

/// Batch schedule from the backend: `{ days: ["MON","WED"], start: "07:00", end: "09:00" }`
class Schedule {
  const Schedule({required this.days, required this.start, required this.end});

  final List<String> days;
  final String start;
  final String end;

  static Schedule? maybe(Object? j) {
    if (j is! Json) return null;
    final days = [for (final d in (j['days'] as List? ?? const [])) d.toString().toUpperCase()];
    final start = j['start'] as String?;
    final end = j['end'] as String?;
    if (days.isEmpty || start == null || end == null) return null;
    days.sort((a, b) => _weekdayKeys.indexOf(a).compareTo(_weekdayKeys.indexOf(b)));
    return Schedule(days: days, start: start, end: end);
  }

  bool runsOn(DateTime d) => days.contains(_weekdayKeys[d.weekday - 1]);

  String get daysLabel =>
      days.length == 7 ? 'Every day' : days.map((d) => d[0] + d.substring(1).toLowerCase()).join(', ');
  String get timeLabel => '${Dates.hm(start)} – ${Dates.hm(end)}';
}

class Batch {
  const Batch({
    required this.id,
    required this.code,
    required this.name,
    required this.startDate,
    required this.endDate,
    required this.status,
    required this.schedule,
    required this.branch,
    required this.courses,
    required this.trainers,
  });

  final String id;
  final String code;
  final String name;
  final String startDate;
  final String? endDate;
  final String status;
  final Schedule? schedule;
  final NamedRef branch;
  final List<NamedRef> courses;
  final List<String> trainers;

  factory Batch.fromJson(Json j) => Batch(
    id: j['id'] as String,
    code: j['code'] as String,
    name: j['name'] as String,
    startDate: j['startDate'] as String,
    endDate: j['endDate'] as String?,
    status: j['status'] as String,
    schedule: Schedule.maybe(j['schedule']),
    branch: NamedRef.fromJson(j['branch'] as Json),
    courses: [for (final c in (j['courses'] as List? ?? const [])) NamedRef.fromJson(c as Json)],
    trainers: [for (final t in (j['trainers'] as List? ?? const [])) ((t as Json)['fullName'] ?? '') as String],
  );

  bool activeOn(DateTime day) {
    if (status != 'running' && status != 'upcoming') return false;
    final d = DateTime(day.year, day.month, day.day);
    if (d.isBefore(Dates.parseDay(startDate))) return false;
    if (endDate != null && d.isAfter(Dates.parseDay(endDate!))) return false;
    return true;
  }
}

class Holiday {
  const Holiday({required this.date, required this.title, required this.branchName});

  final String date;
  final String title;
  final String? branchName;

  factory Holiday.fromJson(Json j) => Holiday(
    date: j['holidayDate'] as String,
    title: j['title'] as String,
    branchName: (j['branch'] as Json?)?['name'] as String?,
  );
}

/// One class occurrence computed from the batch schedule
class ClassSlot {
  const ClassSlot({required this.batch, required this.day, required this.holiday});

  final Batch batch;
  final DateTime day;
  final Holiday? holiday;

  bool get cancelled => holiday != null;
  String get start => batch.schedule!.start;
  String get end => batch.schedule!.end;

  DateTime get startsAt {
    final p = start.split(':').map(int.parse).toList();
    return DateTime(day.year, day.month, day.day, p[0], p[1]);
  }

  DateTime get endsAt {
    final p = end.split(':').map(int.parse).toList();
    return DateTime(day.year, day.month, day.day, p[0], p[1]);
  }
}

/// Classes from [from] for [days] days, using only the batch schedules and holidays from the backend.
/// Holidays are kept in the list (marked cancelled) so the student sees why there is no class.
List<ClassSlot> upcomingClasses(List<Batch> batches, List<Holiday> holidays, DateTime from, {int days = 14}) {
  final byDate = {for (final h in holidays) h.date: h};
  final start = DateTime(from.year, from.month, from.day);
  final out = <ClassSlot>[];
  for (var i = 0; i < days; i++) {
    final d = DateTime(start.year, start.month, start.day + i);
    for (final b in batches) {
      final s = b.schedule;
      if (s == null || !b.activeOn(d) || !s.runsOn(d)) continue;
      out.add(ClassSlot(batch: b, day: d, holiday: byDate[Dates.ymd(d)]));
    }
  }
  out.sort((a, b) => a.startsAt.compareTo(b.startsAt));
  return out;
}

/// The next class that has not ended yet (skips holidays)
ClassSlot? nextClass(List<ClassSlot> slots, DateTime now) {
  for (final s in slots) {
    if (!s.cancelled && s.endsAt.isAfter(now)) return s;
  }
  return null;
}
