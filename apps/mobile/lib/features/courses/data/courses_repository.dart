import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/api/api_x.dart';
import '../../../core/providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../domain/course.dart';

class CoursesRepository {
  CoursesRepository(this._api);

  final ApiClient _api;

  /// Students see only published courses (enforced by the backend)
  Future<Paged<Course>> courses({int page = 1, String? search}) async => Paged.fromJson(
    await _api.getJson('/courses', query: {'page': page, 'pageSize': 20, 'q': search}),
    Course.fromJson,
  );

  Future<Course> course(String id) async => Course.fromJson(await _api.getData<Json>('/courses/$id'));

  Future<CourseAvailability> availability(String courseId) async =>
      CourseAvailability.fromJson(await _api.getData<Json>('/me/courses/$courseId/batches'));

  Future<List<AdmissionRequest>> myRequests() async {
    final list = await _api.getData<List>('/me/admission-requests');
    return [for (final r in list) AdmissionRequest.fromJson(r as Json)];
  }

  /// Creates a PENDING request only. Enrollment happens when the branch admin approves.
  Future<AdmissionRequest> requestAdmission({required String courseId, String? batchId, String? note}) async {
    final r = await _api.postJson(
      '/me/admission-requests',
      body: {
        'courseId': courseId,
        'batchId': ?batchId,
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
      },
    );
    return AdmissionRequest.fromJson(r!['data'] as Json);
  }

  Future<void> cancelRequest(String id) => _api.postJson('/me/admission-requests/$id/cancel');
}

final coursesRepositoryProvider = Provider<CoursesRepository>((ref) {
  ref.watch(currentUserIdProvider); // new user -> fresh repository and data
  ref.watch(dataRevisionProvider); // background mein naya data -> screens update
  return CoursesRepository(ref.watch(apiClientProvider));
});

final courseSearchProvider = NotifierProvider<Selection<String>, String>(() => Selection(() => ''));

final coursesProvider = FutureProvider<Paged<Course>>((ref) {
  final q = ref.watch(courseSearchProvider).trim();
  return ref.watch(coursesRepositoryProvider).courses(search: q.isEmpty ? null : q);
});

final courseProvider = FutureProvider.autoDispose.family<Course, String>(
  (ref, id) => ref.watch(coursesRepositoryProvider).course(id),
);

final courseAvailabilityProvider = FutureProvider.autoDispose.family<CourseAvailability, String>(
  (ref, id) => ref.watch(coursesRepositoryProvider).availability(id),
);

final admissionRequestsProvider = FutureProvider<List<AdmissionRequest>>(
  (ref) => ref.watch(coursesRepositoryProvider).myRequests(),
);
