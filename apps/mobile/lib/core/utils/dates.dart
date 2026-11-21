import 'package:intl/intl.dart';

/// Date helpers. Backend dates are "YYYY-MM-DD" (calendar days) or ISO timestamps (UTC).
abstract final class Dates {
  static final _day = DateFormat('d MMM yyyy');
  static final _dayShort = DateFormat('d MMM');
  static final _dayTime = DateFormat('d MMM yyyy, h:mm a');
  static final _weekday = DateFormat('EEE, d MMM');

  /// "2026-11-21" -> local calendar date (no timezone shift)
  static DateTime parseDay(String ymd) {
    final p = ymd.split('-').map(int.parse).toList();
    return DateTime(p[0], p[1], p[2]);
  }

  static String ymd(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  static String day(String? ymdOrIso) {
    if (ymdOrIso == null || ymdOrIso.isEmpty) return '—';
    final d = ymdOrIso.length == 10 ? parseDay(ymdOrIso) : DateTime.parse(ymdOrIso).toLocal();
    return _day.format(d);
  }

  static String dayShort(DateTime d) => _dayShort.format(d);
  static String weekday(DateTime d) => _weekday.format(d);
  static String dateTime(DateTime d) => _dayTime.format(d.toLocal());

  /// "07:00" -> "7:00 AM"
  static String hm(String hhmm) {
    final p = hhmm.split(':');
    final h = int.parse(p[0]);
    final m = p.length > 1 ? p[1] : '00';
    final h12 = h % 12 == 0 ? 12 : h % 12;
    return '$h12:$m ${h < 12 ? 'AM' : 'PM'}';
  }

  static String relative(DateTime t, {DateTime? now}) {
    final n = now ?? DateTime.now();
    final diff = n.difference(t.toLocal());
    if (diff.inMinutes < 1) return 'Just now';
    if (diff.inMinutes < 60) return '${diff.inMinutes} min ago';
    if (diff.inHours < 24) return '${diff.inHours} h ago';
    if (diff.inDays < 7) return '${diff.inDays} d ago';
    return _day.format(t.toLocal());
  }
}
