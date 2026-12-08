import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/api/api_x.dart';
import '../../../core/errors/api_error.dart';
import '../../../core/providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../domain/profile.dart';

class ProfileRepository {
  ProfileRepository(this._api);

  final ApiClient _api;

  Future<StudentProfile> me() async => StudentProfile.fromJson(await _api.getData<Json>('/me/profile'));

  /// Backend allows a student to change only address and photo
  Future<void> updateAddress(String address) => _api.patchJson('/me/profile', {'address': address.trim()});

  /// Upload (JPG/PNG/WEBP, type checked by the backend) then attach as profile photo
  Future<void> updatePhoto(Uint8List bytes, String fileName) async {
    try {
      final form = FormData.fromMap({'file': MultipartFile.fromBytes(bytes, filename: fileName)});
      final r = await _api.dio.post<Json>('/files', data: form);
      final fileId = (r.data!['data'] as Json)['id'] as String;
      await _api.patchJson('/me/profile', {'photoFileId': fileId});
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  Future<List<StudentDocument>> documents() async {
    final list = await _api.getData<List<dynamic>>('/me/profile/documents');
    return [for (final d in list) StudentDocument.fromJson(d as Json)];
  }

  /// Upload (type checked by the backend) then attach as a document; office verifies it
  Future<void> addDocument({
    required String docType,
    required String fileName,
    String? path,
    Uint8List? bytes,
    void Function(int percent)? onProgress,
  }) async {
    try {
      final part = path != null
          ? await MultipartFile.fromFile(path, filename: fileName)
          : MultipartFile.fromBytes(bytes!, filename: fileName);
      final r = await _api.dio.post<Json>(
        '/files',
        data: FormData.fromMap({'file': part}),
        onSendProgress: (sent, total) {
          if (total > 0) onProgress?.call((sent * 100 / total).round());
        },
      );
      final fileId = (r.data!['data'] as Json)['id'] as String;
      await _api.postJson('/me/profile/documents', body: {'fileId': fileId, 'docType': docType});
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  Future<void> removeDocument(String id) async {
    try {
      await _api.dio.delete<void>('/me/profile/documents/$id');
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  Future<Uint8List> photo(String fileId) async => Uint8List.fromList(await _api.getBytes('/files/$fileId/content'));

  Future<void> changePassword(String current, String next) =>
      _api.postJson('/auth/change-password', body: {'currentPassword': current, 'newPassword': next});
}

final profileRepositoryProvider = Provider<ProfileRepository>((ref) {
  ref.watch(currentUserIdProvider); // new user -> fresh repository and data
  ref.watch(dataRevisionProvider); // background mein naya data -> screens update
  return ProfileRepository(ref.watch(apiClientProvider));
});

final myProfileProvider = FutureProvider<StudentProfile>((ref) => ref.watch(profileRepositoryProvider).me());

final myDocumentsProvider = FutureProvider<List<StudentDocument>>(
  (ref) => ref.watch(profileRepositoryProvider).documents(),
);

/// Profile photo bytes (authenticated download, cached in memory for the session)
final photoProvider = FutureProvider.family<Uint8List, String>(
  (ref, fileId) => ref.watch(profileRepositoryProvider).photo(fileId),
);
