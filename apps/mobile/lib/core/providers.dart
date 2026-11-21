import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/config.dart';
import 'api/api_client.dart';
import 'storage/token_store.dart';

/// main_dev / main_prod isse override karte hain
final configProvider = Provider<AppConfig>((ref) => AppConfig.dev);

final tokenStoreProvider = Provider<TokenStore>((ref) => TokenStore());

final apiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient(baseUrl: ref.watch(configProvider).apiBaseUrl, tokens: ref.watch(tokenStoreProvider));
});

/// Simple holder for UI selections (search text, selected month). Riverpod 3 replacement
/// for the legacy StateProvider: `ref.read(p.notifier).set(v)`.
class Selection<T> extends Notifier<T> {
  Selection(this._initial);
  final T Function() _initial;

  @override
  T build() => _initial();

  void set(T value) => state = value;
}
