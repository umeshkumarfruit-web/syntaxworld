import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../domain/trainer_models.dart';

/// Trainer APIs. The backend decides scope from the token: only assigned batches and their
/// students; this class never sends a trainer or branch id.
class TrainerRepository {
  TrainerRepository(this._api);

  final ApiClient _api;

  Future<StaffProfile> profile() async => StaffProfile.fromJson(await _api.getData<Json>('/me/staff-profile'));

  Future<TrainerSummary> summary() async => TrainerSummary.fromJson(await _api.getData<Json>('/me/trainer/summary'));

  Future<List<RosterStudent>> roster(String batchId) async {
    final list = await _api.getData<List>('/batches/$batchId/students');
    return [for (final s in list) RosterStudent.fromJson(s as Json)];
  }

  Future<Paged<StudentBrief>> students({int page = 1, String? search, String? batchId}) async => Paged.fromJson(
    await _api.getJson(
      '/students',
      query: {
        'page': page,
        'pageSize': 20,
        'q': (search?.trim().isEmpty ?? true) ? null : search!.trim(),
        'batchId': batchId,
      },
    ),
    StudentBrief.fromJson,
  );

  Future<StudentBrief> student(String id) async => StudentBrief.fromJson(await _api.getData<Json>('/students/$id'));

  Future<StudentAttendanceView> studentAttendance(String id) async =>
      StudentAttendanceView.fromJson(await _api.getData<Json>('/attendance/students/$id'));

  Future<Paged<SessionItem>> sessions({int page = 1, String? batchId}) async => Paged.fromJson(
    await _api.getJson('/attendance/sessions', query: {'page': page, 'pageSize': 20, 'batchId': batchId}),
    SessionItem.fromJson,
  );

  Future<SessionDetail> session(String id) async =>
      SessionDetail.fromJson(await _api.getData<Json>('/attendance/sessions/$id'));

  /// Today only (the backend rejects other dates for trainers). Returns the new session id.
  Future<String> submitAttendance(String batchId, Map<String, String> statuses) async {
    final r = await _api.postJson(
      '/attendance/sessions',
      body: {
        'batchId': batchId,
        'records': [
          for (final e in statuses.entries) {'studentId': e.key, 'status': e.value},
        ],
      },
    );
    return ((r!['data'] as Json)['id'] ?? '') as String;
  }

  Future<MyDay?> myDay() async {
    final d = await _api.getData<Object?>('/attendance/me/today');
    return d is Json ? MyDay.fromJson(d) : null;
  }

  /// Location is optional; the backend decides inside/outside the branch geofence.
  /// Returns the backend verdict (for example "ok", "outside_fence", "suspicious").
  Future<String?> punch({required bool checkOut, double? lat, double? lng, double? accuracyM, bool mocked = false}) async {
    final r = await _api.postJson(
      checkOut ? '/attendance/me/check-out' : '/attendance/me/check-in',
      body: {
        // backend accepts at most 6 decimals (~10 cm); GPS gives more
        if (lat != null) 'lat': round6(lat),
        if (lng != null) 'lng': round6(lng),
        if (accuracyM != null) 'accuracyM': accuracyM.clamp(0, 100000).round(),
        if (mocked) 'mocked': true,
        'clientTime': DateTime.now().toUtc().toIso8601String(),
      },
    );
    return (r?['data'] as Json?)?['verdict'] as String?;
  }

  /// Upload own image (type checked by the backend) and set it as the profile photo
  Future<void> updatePhoto(Uint8List bytes, String fileName) async {
    try {
      final form = FormData.fromMap({'file': MultipartFile.fromBytes(bytes, filename: fileName)});
      final r = await _api.dio.post<Json>('/files', data: form);
      final fileId = (r.data!['data'] as Json)['id'] as String;
      await _api.patchJson('/me/staff-profile', {'photoFileId': fileId});
    } catch (e) {
      throw ApiError.from(e);
    }
  }
}

final trainerRepositoryProvider = Provider<TrainerRepository>((ref) {
  ref.watch(currentUserIdProvider); // new user -> fresh data
  ref.watch(dataRevisionProvider); // background mein naya data -> screens update
  return TrainerRepository(ref.watch(apiClientProvider));
});

final staffProfileProvider = FutureProvider<StaffProfile>((ref) => ref.watch(trainerRepositoryProvider).profile());
final trainerSummaryProvider = FutureProvider<TrainerSummary>((ref) => ref.watch(trainerRepositoryProvider).summary());
final myDayProvider = FutureProvider<MyDay?>((ref) => ref.watch(trainerRepositoryProvider).myDay());

final rosterProvider = FutureProvider.autoDispose.family<List<RosterStudent>, String>(
  (ref, batchId) => ref.watch(trainerRepositoryProvider).roster(batchId),
);
final studentProvider = FutureProvider.autoDispose.family<StudentBrief, String>(
  (ref, id) => ref.watch(trainerRepositoryProvider).student(id),
);
final studentAttendanceProvider = FutureProvider.autoDispose.family<StudentAttendanceView, String>(
  (ref, id) => ref.watch(trainerRepositoryProvider).studentAttendance(id),
);
final sessionProvider = FutureProvider.autoDispose.family<SessionDetail, String>(
  (ref, id) => ref.watch(trainerRepositoryProvider).session(id),
);

/// Coordinates rounded to 6 decimal places (what the API accepts)
double round6(double v) => (v * 1e6).round() / 1e6;
