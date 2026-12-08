import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/providers.dart';
import '../../auth/presentation/auth_controller.dart';

/// Phase 8 LMS API. All permission, enrollment, deadline and scoring rules live on the backend;
/// the app only displays what the server returns.
class LmsRepository {
  LmsRepository(this._api, this._baseUrl);

  final ApiClient _api;
  final String _baseUrl;

  /// Signed media links are relative (`/api/v1/media/...`): make them absolute for players / browsers
  Uri absolute(String path) => Uri.parse(_baseUrl).resolve(path);

  Future<Json?> _put(String path, Object body) async {
    try {
      return (await _api.dio.put<Json>(path, data: body)).data;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  Future<void> _delete(String path) async {
    try {
      await _api.dio.delete<void>(path);
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  Future<Json> _post(String path, [Object? body]) async => (await _api.postJson(path, body: body))!['data'] as Json;
  Future<Json> _patch(String path, Object body) async => (await _api.patchJson(path, body))!['data'] as Json;
  Future<List<Json>> _list(String path, {Map<String, dynamic>? query}) async => [
    for (final e in await _api.getData<List>(path, query: query)) e as Json,
  ];
  Future<Paged<Json>> _paged(String path, Map<String, dynamic> query) async =>
      Paged.fromJson(await _api.getJson(path, query: {'pageSize': 20, ...query}), (j) => j);

  /// Upload one file (streams from disk when a path is given - large videos never load fully in memory)
  Future<String> upload({
    String? path,
    List<int>? bytes,
    required String name,
    void Function(int percent)? onProgress,
  }) async {
    try {
      // Server accepts at most ~4 MB per request (Vercel), so bigger files go straight to
      // cloud storage with a short-lived link from the backend.
      if (path != null) {
        final size = await File(path).length();
        if (size > directUploadAboveBytes) {
          return await _directUpload(path: path, name: name, size: size, onProgress: onProgress);
        }
      }
      final file = path != null
          ? await MultipartFile.fromFile(path, filename: name)
          : MultipartFile.fromBytes(bytes!, filename: name);
      final r = await _api.dio.post<Json>(
        '/files',
        data: FormData.fromMap({'file': file}),
        onSendProgress: (sent, total) {
          if (total > 0) onProgress?.call((sent * 100 / total).floor());
        },
      );
      return (r.data!['data'] as Json)['id'] as String;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  static const directUploadAboveBytes = 4 * 1024 * 1024;

  Future<String> _directUpload({
    required String path,
    required String name,
    required int size,
    void Function(int percent)? onProgress,
  }) async {
    final s = await _post('/files/direct', {'fileName': name, 'sizeBytes': size});
    final headers = <String, dynamic>{
      for (final e in (s['headers'] as Map).entries) e.key as String: e.value,
      Headers.contentLengthHeader: size,
    };
    // Plain Dio: the presigned URL carries its own auth (never send our access token there)
    final put = Dio(BaseOptions(connectTimeout: const Duration(seconds: 30), sendTimeout: const Duration(minutes: 30)));
    try {
      await put.put<void>(
        s['uploadUrl'] as String,
        data: File(path).openRead(),
        options: Options(headers: headers),
        onSendProgress: (sent, total) {
          if (size > 0) onProgress?.call((sent * 99 / size).floor().clamp(0, 99));
        },
      );
    } on DioException catch (e) {
      throw ApiError(
        'UPLOAD_FAILED',
        'Upload failed. Check your internet and try again.',
        status: e.response?.statusCode,
      );
    } finally {
      put.close();
    }
    final f = await _post('/files/direct/complete', {'ticket': s['ticket'], 'fileName': name});
    onProgress?.call(100);
    return f['id'] as String;
  }

  // ======================= Student =======================
  Future<Json> dashboard() => _api.getData<Json>('/lms/student/dashboard');
  Future<List<Json>> myCourses() => _list('/lms/student/courses');
  Future<Json> course(String id) => _api.getData<Json>('/lms/student/courses/$id');
  Future<Json> completion(String courseId) => _api.getData<Json>('/lms/student/courses/$courseId/completion');
  Future<Json> requestCertificate(String courseId) => _post('/lms/student/courses/$courseId/certificate');
  Future<List<Json>> certificates() => _list('/lms/student/certificates');
  Future<List<int>> certificatePdf(String id) => _api.getBytes('/lms/certificates/$id/pdf');

  Future<Json> lesson(String id) => _api.getData<Json>('/lms/student/lessons/$id');
  Future<Json> lessonMedia(String id) => _api.getData<Json>('/lms/lessons/$id/media');
  Future<Json> saveProgress(String id, {int? positionSec, int? watchedSec, bool? completed}) async =>
      (await _put('/lms/student/lessons/$id/progress', {
            'positionSec': ?positionSec,
            'watchedSec': ?watchedSec,
            'completed': ?completed,
          }))!['data']
          as Json;

  Future<Paged<Json>> materials({String? courseId, int page = 1}) =>
      _paged('/lms/student/materials', {'courseId': courseId, 'page': page});
  Future<Json> materialMedia(String id) => _api.getData<Json>('/lms/materials/$id/media');
  Future<void> materialViewed(String id) => _api.postJson('/lms/student/materials/$id/viewed');

  Future<Paged<Json>> assessments({required String kind, String? bucket, int page = 1}) =>
      _paged('/lms/student/assessments', {'kind': kind, 'bucket': bucket, 'page': page});
  Future<Json> assessment(String id) => _api.getData<Json>('/lms/student/assessments/$id');
  Future<Json> startAttempt(String id) => _post('/lms/student/assessments/$id/start');
  Future<Json> attempt(String id) => _api.getData<Json>('/lms/student/attempts/$id');
  Future<Json> saveAnswer(String attemptId, String questionId, {List<String>? optionIds, String? text}) async =>
      (await _put('/lms/student/attempts/$attemptId/answers', {
            'questionId': questionId,
            'selectedOptionIds': ?optionIds,
            'answerText': ?text,
          }))!['data']
          as Json;
  Future<Json> submitAttempt(String id) => _post('/lms/student/attempts/$id/submit');
  Future<Json> result(String id) => _api.getData<Json>('/lms/student/attempts/$id/result');

  Future<Paged<Json>> myAssignments({String? filter, int page = 1}) =>
      _paged('/lms/student/assignments', {'filter': filter, 'page': page});
  Future<Json> myAssignment(String id) => _api.getData<Json>('/lms/student/assignments/$id');
  Future<Json> submitAssignment(String id, {required List<String> fileIds, String? text}) => _post(
    '/lms/student/assignments/$id/submit',
    {'fileIds': fileIds, if (text != null && text.trim().isNotEmpty) 'answerText': text.trim()},
  );
  Future<Json> attachmentUrl(String assignmentId, String fileId) =>
      _api.getData<Json>('/lms/assignments/$assignmentId/attachments/$fileId/url');
  Future<Json> submissionFileUrl(String submissionId, String fileId) =>
      _api.getData<Json>('/lms/submissions/$submissionId/files/$fileId/url');

  // ======================= Trainer =======================
  Future<List<Json>> staffCourses() => _list('/lms/courses');
  Future<Json> outline(String courseId, {String? batchId}) =>
      _api.getData<Json>('/lms/courses/$courseId/outline', query: {'batchId': batchId});
  Future<Json> createModule(String courseId, {required String batchId, required String title, String? description}) =>
      _post('/lms/courses/$courseId/modules', {'title': title, 'batchId': batchId, 'description': ?description});
  Future<Json> createLesson(String moduleId, Json body) => _post('/lms/modules/$moduleId/lessons', body);
  Future<Json> updateLesson(String id, Json body) => _patch('/lms/lessons/$id', body);
  Future<Json> setLessonPublished(String id, bool publish) =>
      _post('/lms/lessons/$id/${publish ? 'publish' : 'unpublish'}');
  Future<void> deleteLesson(String id) => _delete('/lms/lessons/$id');

  Future<Paged<Json>> staffMaterials({required String courseId, String? batchId, int page = 1}) =>
      _paged('/lms/materials', {'courseId': courseId, 'batchId': batchId, 'page': page});
  Future<Json> createMaterial(Json body) => _post('/lms/materials', body);
  Future<Json> setMaterialPublished(String id, bool publish) =>
      _post('/lms/materials/$id/${publish ? 'publish' : 'unpublish'}');
  Future<void> deleteMaterial(String id) => _delete('/lms/materials/$id');

  Future<Paged<Json>> questions({required String courseId, String? q, int page = 1}) =>
      _paged('/lms/questions', {'courseId': courseId, 'q': q, 'page': page});
  Future<Json> createQuestion(Json body) => _post('/lms/questions', body);
  Future<Json> archiveQuestion(String id) => _post('/lms/questions/$id/archive');

  Future<Paged<Json>> staffAssessments({String? courseId, String? kind, int page = 1}) =>
      _paged('/lms/assessments', {'courseId': courseId, 'kind': kind, 'page': page});
  Future<Json> createAssessment(Json body) => _post('/lms/assessments', body);
  Future<Json> staffAssessment(String id) => _api.getData<Json>('/lms/assessments/$id');
  Future<Json> setAssessmentQuestions(String id, List<String> questionIds) async =>
      (await _put('/lms/assessments/$id/questions', {
            'items': [
              for (final q in questionIds) {'questionId': q},
            ],
          }))!['data']
          as Json;
  Future<Json> publishAssessment(String id) => _post('/lms/assessments/$id/publish');
  Future<Json> closeAssessment(String id) => _post('/lms/assessments/$id/close');
  Future<Paged<Json>> attempts(String id, {int page = 1}) => _paged('/lms/assessments/$id/attempts', {'page': page});
  Future<Json> attemptReview(String id) => _api.getData<Json>('/lms/attempts/$id');
  Future<Json> gradeAttempt(String id, List<Json> answers) => _post('/lms/attempts/$id/grade', {'answers': answers});

  Future<Paged<Json>> staffAssignments({String? courseId, int page = 1}) =>
      _paged('/lms/assignments', {'courseId': courseId, 'page': page});
  Future<Json> createAssignment(Json body) => _post('/lms/assignments', body);
  Future<Json> publishAssignment(String id) => _post('/lms/assignments/$id/publish');
  Future<Paged<Json>> submissions(String assignmentId, {int page = 1}) =>
      _paged('/lms/assignments/$assignmentId/submissions', {'page': page});
  Future<Json> submission(String id) => _api.getData<Json>('/lms/submissions/$id');
  Future<Json> startReview(String id) => _post('/lms/submissions/$id/review');
  Future<Json> gradeSubmission(String id, num marks, String? feedback) => _post('/lms/submissions/$id/grade', {
    'marks': marks,
    if (feedback != null && feedback.isNotEmpty) 'feedback': feedback,
  });
  Future<Json> returnSubmission(String id, String feedback) =>
      _post('/lms/submissions/$id/return', {'feedback': feedback});

  // ---------------- lectures (batch class + recording) ----------------
  Future<List<Json>> lectures({required String batchId}) => _list('/lms/lectures', query: {'batchId': batchId});
  Future<Json> createLecture({
    required String batchId,
    required String title,
    required DateTime scheduledAt,
    int? durationMin,
  }) => _post('/lms/lectures', {
    'batchId': batchId,
    'title': title,
    'scheduledAt': scheduledAt.toUtc().toIso8601String(),
    'durationMin': ?durationMin,
  });
  Future<Json> updateLecture(String id, Json body) => _patch('/lms/lectures/$id', body);
  Future<void> deleteLecture(String id) => _delete('/lms/lectures/$id');
  Future<Json> setLectureRecording(String id, {String? fileId, String? externalUrl, String? courseId}) async =>
      (await _put('/lms/lectures/$id/recording', {
            'fileId': ?fileId,
            'externalUrl': ?externalUrl,
            'courseId': ?courseId,
          }))!['data']
          as Json;
  Future<void> removeLectureRecording(String id) => _delete('/lms/lectures/$id/recording');
  Future<List<Json>> studentLectures() => _list('/lms/student/lectures');

  Future<Paged<Json>> studentsProgress({required String courseId, String? batchId, int page = 1}) =>
      _paged('/lms/progress/students', {'courseId': courseId, 'batchId': batchId, 'page': page});
}

final lmsRepositoryProvider = Provider<LmsRepository>((ref) {
  ref.watch(currentUserIdProvider); // new user -> fresh repository and data
  ref.watch(dataRevisionProvider); // background mein naya data -> screens update
  return LmsRepository(ref.watch(apiClientProvider), ref.watch(configProvider).apiBaseUrl);
});

// ---------------- providers (student) ----------------
final lmsDashboardProvider = FutureProvider.autoDispose<Json>((ref) => ref.watch(lmsRepositoryProvider).dashboard());
final lmsCourseProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(lmsRepositoryProvider).course(id),
);
final lmsCompletionProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(lmsRepositoryProvider).completion(id),
);
final lmsLessonProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(lmsRepositoryProvider).lesson(id),
);
final lmsCertificatesProvider = FutureProvider.autoDispose<List<Json>>(
  (ref) => ref.watch(lmsRepositoryProvider).certificates(),
);
final lmsAssessmentProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(lmsRepositoryProvider).assessment(id),
);
final lmsResultProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(lmsRepositoryProvider).result(id),
);
final lmsAssignmentProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(lmsRepositoryProvider).myAssignment(id),
);

final lmsStudentLecturesProvider = FutureProvider.autoDispose<List<Json>>(
  (ref) => ref.watch(lmsRepositoryProvider).studentLectures(),
);

// ---------------- providers (trainer) ----------------
final staffCoursesProvider = FutureProvider.autoDispose<List<Json>>(
  (ref) => ref.watch(lmsRepositoryProvider).staffCourses(),
);
final staffOutlineProvider = FutureProvider.autoDispose.family<Json, (String, String?)>(
  (ref, k) => ref.watch(lmsRepositoryProvider).outline(k.$1, batchId: k.$2),
);
final staffAssessmentProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(lmsRepositoryProvider).staffAssessment(id),
);
final attemptReviewProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(lmsRepositoryProvider).attemptReview(id),
);
final submissionProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(lmsRepositoryProvider).submission(id),
);
final staffLecturesProvider = FutureProvider.autoDispose.family<List<Json>, String>(
  (ref, batchId) => ref.watch(lmsRepositoryProvider).lectures(batchId: batchId),
);
