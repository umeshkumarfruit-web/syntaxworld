import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/api/api_x.dart';
import '../../../core/providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../../core/utils/dates.dart';
import '../domain/attendance.dart';

class AttendanceRepository {
  AttendanceRepository(this._api);

  final ApiClient _api;

  /// Own attendance only: the backend uses the logged-in user, the app never sends a student id
  Future<MyAttendance> month(DateTime month) async {
    final from = DateTime(month.year, month.month, 1);
    final last = DateTime(month.year, month.month + 1, 0);
    final today = DateTime.now();
    final to = last.isAfter(today) ? today : last;
    return MyAttendance.fromJson(
      await _api.getData<Json>(
        '/me/attendance',
        query: {'from': Dates.ymd(from), 'to': Dates.ymd(to.isBefore(from) ? from : to)},
      ),
    );
  }

  Future<List<CorrectionRequest>> corrections() async {
    final list = await _api.getData<List>('/me/attendance-corrections');
    return [for (final c in list) CorrectionRequest.fromJson(c as Json)];
  }

  /// A request only. Attendance changes only if the branch admin approves.
  Future<void> requestCorrection({required String sessionId, required String status, required String reason}) =>
      _api.postJson(
        '/me/attendance-corrections',
        body: {'sessionId': sessionId, 'requestedStatus': status, 'reason': reason.trim()},
      );
}

final attendanceRepositoryProvider = Provider<AttendanceRepository>((ref) {
  ref.watch(currentUserIdProvider); // new user -> fresh repository and data
  return AttendanceRepository(ref.watch(apiClientProvider));
});

/// Selected month on the Attendance tab (first day of month)
final attendanceMonthProvider = NotifierProvider<Selection<DateTime>, DateTime>(
  () => Selection(() => DateTime(DateTime.now().year, DateTime.now().month)),
);

final myAttendanceProvider = FutureProvider<MyAttendance>(
  (ref) => ref.watch(attendanceRepositoryProvider).month(ref.watch(attendanceMonthProvider)),
);

final correctionsProvider = FutureProvider<List<CorrectionRequest>>(
  (ref) => ref.watch(attendanceRepositoryProvider).corrections(),
);
