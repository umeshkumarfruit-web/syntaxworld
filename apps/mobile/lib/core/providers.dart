import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/config.dart';
import 'api/api_client.dart';
import 'api/response_cache.dart';
import 'storage/token_store.dart';

/// main_dev / main_prod isse override karte hain
final configProvider = Provider<AppConfig>((ref) => AppConfig.dev);

final tokenStoreProvider = Provider<TokenStore>((ref) => TokenStore());

/// Phone par GET cache (fast start). Tests isse null kar sakte hain.
final responseCacheProvider = Provider<ResponseCache?>((ref) => DiskResponseCache());

final apiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient(
    baseUrl: ref.watch(configProvider).apiBaseUrl,
    tokens: ref.watch(tokenStoreProvider),
    cache: ref.watch(responseCacheProvider),
  );
});

/// Background mein naya data aaya -> badhta hai; repositories ise watch karti hain taaki screens update hon
class DataRevision extends Notifier<int> {
  @override
  int build() {
    ref.watch(apiClientProvider).onDataChanged = () => state++;
    return 0;
  }
}

final dataRevisionProvider = NotifierProvider<DataRevision, int>(DataRevision.new);

/// Simple holder for UI selections (search text, selected month). Riverpod 3 replacement
/// for the legacy StateProvider: `ref.read(p.notifier).set(v)`.
class Selection<T> extends Notifier<T> {
  Selection(this._initial);
  final T Function() _initial;

  @override
  T build() => _initial();

  void set(T value) => state = value;
}
