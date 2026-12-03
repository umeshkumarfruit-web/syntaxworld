import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/api/api_x.dart';
import '../../../core/providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../domain/notice.dart';

class NotificationsRepository {
  NotificationsRepository(this._api);

  final ApiClient _api;

  Future<Paged<AppNotification>> notifications({int page = 1}) async => Paged.fromJson(
    await _api.getJson('/me/notifications', query: {'page': page, 'pageSize': 20}),
    AppNotification.fromJson,
  );

  Future<int> unreadCount() async =>
      ((await _api.getData<Json>('/me/notifications/unread-count'))['unreadCount'] ?? 0) as int;

  Future<void> markRead(String id) => _api.postJson('/me/notifications/$id/read');
  Future<void> markAllRead() => _api.postJson('/me/notifications/read-all');

  /// Published announcements for the student (institute / own branch / own batch)
  Future<Paged<Announcement>> announcements({int page = 1, int pageSize = 20}) async => Paged.fromJson(
    await _api.getJson('/me/announcements', query: {'page': page, 'pageSize': pageSize}),
    Announcement.fromJson,
  );

  Future<({String? institute, Json? branch})> support() async {
    final d = await _api.getData<Json>('/me/support');
    return (institute: (d['institute'] as Json?)?['name'] as String?, branch: d['branch'] as Json?);
  }
}

final notificationsRepositoryProvider = Provider<NotificationsRepository>((ref) {
  ref.watch(currentUserIdProvider); // new user -> fresh repository and data
  ref.watch(dataRevisionProvider); // background mein naya data -> screens update
  return NotificationsRepository(ref.watch(apiClientProvider));
});

final unreadCountProvider = FutureProvider<int>((ref) => ref.watch(notificationsRepositoryProvider).unreadCount());

final recentAnnouncementsProvider = FutureProvider<List<Announcement>>(
  (ref) async => (await ref.watch(notificationsRepositoryProvider).announcements(pageSize: 3)).items,
);

final supportProvider = FutureProvider((ref) => ref.watch(notificationsRepositoryProvider).support());
