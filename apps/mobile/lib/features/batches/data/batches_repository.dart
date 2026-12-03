import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_client.dart';
import '../../../core/api/api_x.dart';
import '../../../core/providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../domain/batch.dart';

class BatchesRepository {
  BatchesRepository(this._api);

  final ApiClient _api;

  /// Backend scopes `/batches` to the student's own active enrollments
  Future<List<Batch>> myBatches() async {
    final list = Paged.fromJson((await _api.getJson('/batches', query: {'pageSize': 50})), Batch.fromJson).items;
    // details include trainers
    return Future.wait(list.map((b) => batch(b.id)));
  }

  Future<Batch> batch(String id) async => Batch.fromJson(await _api.getData<Json>('/batches/$id'));

  /// Holidays (institute-wide + own branch) from today
  Future<List<Holiday>> holidays(DateTime from) async {
    final list = await _api.getData<List>(
      '/holidays',
      query: {'from': '${from.year}-${from.month.toString().padLeft(2, '0')}-${from.day.toString().padLeft(2, '0')}'},
    );
    return [for (final h in list) Holiday.fromJson(h as Json)];
  }
}

final batchesRepositoryProvider = Provider<BatchesRepository>((ref) {
  ref.watch(currentUserIdProvider); // new user -> fresh repository and data
  ref.watch(dataRevisionProvider); // background mein naya data -> screens update
  return BatchesRepository(ref.watch(apiClientProvider));
});

final myBatchesProvider = FutureProvider<List<Batch>>((ref) => ref.watch(batchesRepositoryProvider).myBatches());

final holidaysProvider = FutureProvider<List<Holiday>>((ref) {
  final now = DateTime.now();
  return ref.watch(batchesRepositoryProvider).holidays(DateTime(now.year, now.month, 1));
});

/// Next 14 days of classes, built only from backend schedules + holidays
final timetableProvider = FutureProvider<List<ClassSlot>>((ref) async {
  final batches = await ref.watch(myBatchesProvider.future);
  final holidays = await ref.watch(holidaysProvider.future);
  return upcomingClasses(batches, holidays, DateTime.now());
});
